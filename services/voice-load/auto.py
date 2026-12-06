import hashlib
import hmac
import http.server
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

from capacity import (
    build_plan, PROFILES,
    COHORT_WARMUP, COHORT_START_LEAD,
    COHORT_CLEANUP_GRACE,
    COHORT_PREP_CLEANUP_RESERVE
)
from measurement import read_measurement

SHARDS = int(os.getenv("LOAD_SHARD_COUNT", "2"))

if SHARDS not in (2, 4, 8):
    raise ValueError("Invalid SFU count")

WORKERS_PER_SFU = int(os.getenv(
    "LOAD_WORKERS_PER_SHARD", "25"
))

TARGET_USERS = int(os.getenv(
    "LOAD_TARGET_USERS", str(SHARDS * 250)
))

if not 1 <= WORKERS_PER_SFU <= 25:
    raise ValueError("Invalid worker count")

TOTAL_WORKERS = SHARDS * WORKERS_PER_SFU

PROFILE_NAMES = tuple(
    os.getenv(
        "LOAD_PROFILES", "normal"
    ).split(",")
)

if (
    not PROFILE_NAMES
    or len(PROFILE_NAMES) > len(PROFILES)
    or len(set(PROFILE_NAMES)) != len(PROFILE_NAMES)
    or any(p not in PROFILES for p in PROFILE_NAMES)
):
    raise ValueError("Invalid load profiles")

STAGES = tuple(
    {
        job["rank"]: job
        for job in build_plan(
            profile, SHARDS,
            TARGET_USERS, WORKERS_PER_SFU
        )
    }
    for profile in PROFILE_NAMES
)

MODE = os.getenv(
    "LOAD_TEST_MODE", "FULL"
).upper()

MODES = {
    "FAST": (30, 5),
    "FULL": (120, 10),
    "SOAK": (3600, 10),
}

if MODE not in MODES:
    raise ValueError("Invalid test mode")

DURATION, INTERVAL = MODES[MODE]

WARMUP = (
    COHORT_WARMUP if os.getenv("LOAD_SECURE_MODE") == "true"
    else 420
)
START_LEAD = 25

MAX_ATTEMPTS = 3

PREPARATION_LIMIT = 85
HEAVY_PREPARATION_LIMIT = 125
READY_GRACE = 8
PREPARATION_CLEANUP_GRACE = (
    COHORT_PREP_CLEANUP_RESERVE
    if os.getenv("LOAD_SECURE_MODE") == "true"
    else 18
)

CLEANUP_GRACE = (
    COHORT_CLEANUP_GRACE
    if os.getenv("LOAD_SECURE_MODE") == "true"
    else 18
)
REPORT_RESERVE = 7
STAGE_FINISH_GRACE = max(90, CLEANUP_GRACE + 60)
WORKER_FINISH_GRACE = max(75, CLEANUP_GRACE + 45)

def cleanup_turn(rank, pending, shards):

    eligible = [
        r for r in pending
        if r % shards == rank % shards
    ]

    return bool(eligible) and rank == min(eligible)


def verified_marker(path):

    try:
        return path.read_text() == "ok"
    except OSError:
        return False


def read_readiness(
    path, job, cutoff, require_streams=True
):

    try:

        data = json.loads(path.read_text())

        stamp = data["timestamp"]

        return (
            type(stamp) in (int, float)
            and job["join_at"] <= stamp <= cutoff
            and stamp <= time.time() + 2
            and data.get("members") == job.get("members")
            and data["connected"] == job["users"]
            and data["published"] == job["speakers"]
            and type(data["observed"]) is int
            and (
                data["observed"] == job["streams"]
                if require_streams else
                0 <= data["observed"] <= job["streams"]
            )
            and data["reconnects"] == 0
            and data["disconnects"] == 0
        )

    except (
        OSError, ValueError,
        KeyError, TypeError
    ):
        return False

def preparation_cutoff(job, now):

    if job.get("members"):
        return (
            job["prepare_deadline"]
            - PREPARATION_CLEANUP_GRACE
            - REPORT_RESERVE
            - READY_GRACE
        )


    limit = (
        HEAVY_PREPARATION_LIMIT
        if job.get("members") or job.get("streams", 0) >= 200
        else PREPARATION_LIMIT
    )

    return min(
        max(now, job["join_at"]) + limit,
        job["prepare_deadline"]
        - PREPARATION_CLEANUP_GRACE
        - REPORT_RESERVE
        - READY_GRACE
    )

def watchdog_expired(state, cutoff, now):

    return (
        not state.get("ready")
        and now >= cutoff + READY_GRACE
    )

def retry_allowed(report, job, attempt, now):

    return (
        not job.get("members")
        and attempt < MAX_ATTEMPTS
        and report.get("exit_code") != 0
        and report.get("ready") is False
        and report.get("cleanup") is True
        and report.get("windows") == 0
        and report.get("failure_phase") in (
            "CONNECT", "PUBLISH", "SUBSCRIBE"
        )
        and not job.get("start")
        and now + 35 < job["prepare_deadline"]
    )

HARD_TIMEOUT = (
    720 + len(STAGES) *
    (WARMUP + START_LEAD + DURATION + STAGE_FINISH_GRACE)
    + 120
)

PORT = 8090

assert os.getenv(
    "RAILWAY_ENVIRONMENT_NAME"
) == "staging"

if os.getenv("LOAD_AUTO_ENABLED") != "true":
    print("AUTO LOAD DISABLED")
    sys.exit(0)

RUN = os.environ["LOAD_RUN_ID"]

assert re.fullmatch(
    r"[a-zA-Z0-9_-]{8,64}", RUN
)

secure_mode = os.getenv(
    "LOAD_SECURE_MODE", "false"
)

if secure_mode not in ("true", "false"):
    raise RuntimeError("Invalid secure mode")

if secure_mode == "true":

    control_secret = os.environ["LOAD_CONTROL_SECRET"]

    if len(control_secret) < 32:
        raise RuntimeError("Invalid control secret")

    if SHARDS != 4 or TARGET_USERS != 1000:
        raise RuntimeError("Invalid secure capacity")

    if WORKERS_PER_SFU != 16:
        raise RuntimeError("Invalid secure workers")

    if any(
        p not in ("crowded", "listeners")
        for p in PROFILE_NAMES
    ):
        raise RuntimeError("Invalid secure profile")

else:

    control_secret = os.environ["LIVEKIT_API_SECRET"]

AUTH = hmac.new(
    control_secret.encode(),
    ("lidya-load-control:" + RUN).encode(),
    hashlib.sha256
).hexdigest()

ENDPOINT = (
    "http://lidyachat-voice-coordinator"
    ".railway.internal:8090"
)

def emit(event, **data):
    print(
        event,
        json.dumps(data, sort_keys=True),
        flush=True
    )

class Coordinator:

    def __init__(self):
        self.workers = {}
        self.accepted_reports = set()
        self.assigned_ranks = set()
        self.reports = {}
        self.failed_workers = set()
        self.ready_workers = set()
        self.topology_workers = set()
        self.published_workers = set()
        self.measured_workers = set()
        self.prepare_deadline = 0
        self.index = -1
        self.start = 0
        self.join_start = 0
        self.deadline = time.time() + 720
        self.terminal = None
        self.finished = 0
        self.hard_deadline = time.time() + HARD_TIMEOUT

    def stop(self, passed, reason):

        if self.terminal is not None:
            return

        self.terminal = passed
        self.finished = time.time()

        emit(
            "AUTO_FINAL",
            passed=passed,
            reason=reason,
            completed_stages=max(
                0, min(len(STAGES), self.index)
            )
        )

    def advance(self):

        self.index += 1

        if self.index == len(STAGES):
            self.stop(True, "ALL_STAGES_PASSED")
            return

        self.reports = {}
        self.failed_workers = set()
        self.ready_workers = set()
        self.topology_workers = set()
        self.published_workers = set()
        self.measured_workers = set()
        self.assigned_ranks = set()
        self.join_start = int(time.time())
        self.start = 0
        self.prepare_deadline = (
            self.join_start + WARMUP
        )
        self.deadline = self.prepare_deadline

        emit(
            "STAGE_START",
            stage=self.index + 1,
            profile=PROFILE_NAMES[self.index],
            rooms=sum(
                j["rooms"]
                for j in STAGES[self.index].values()
            ),
            users=sum(
                j["users"]
                for j in STAGES[self.index].values()
            ),
            speakers=sum(
                j["speakers"]
                for j in STAGES[self.index].values()
            ),
            streams=sum(
                j["streams"]
                for j in STAGES[self.index].values()
            ),
            mode=MODE,
            duration=DURATION,
            prepare_deadline=self.prepare_deadline,
            start=self.start
        )

    def tick(self):

        if self.terminal is not None:
            return

        if time.time() > self.hard_deadline:
            self.stop(False, "HARD_TIMEOUT")

        elif time.time() > self.deadline:

            if self.index >= 0 and not self.start:

                missing = sorted(
                    rank
                    for worker, rank in self.workers.items()
                    if rank in STAGES[self.index]
                    and worker not in self.ready_workers
                )

                emit(
                    "READINESS_TIMEOUT",
                    stage=self.index + 1,
                    missing_ranks=missing,
                    unassigned_ranks=sorted(
                        set(STAGES[self.index])
                        - self.assigned_ranks
                    ),
                    ready=len(self.ready_workers),
                    expected=len(STAGES[self.index])
                )

            self.stop(False, "STAGE_TIMEOUT")

        elif (
            self.index == -1
            and len(self.workers) == TOTAL_WORKERS
        ):
            self.advance()

    def poll(
        self, worker, shard,
        ready_stage=None, measured_stage=None,
        topology_stage=None, published_stage=None
    ):

        if type(shard) is not int or not 0 <= shard < SHARDS:
            return {"action": "stop"}

        if (
            worker in self.workers
            and self.workers[worker] % SHARDS != shard
        ):
            return {"action": "stop"}

        self.tick()

        if self.terminal is not None:
            return {
                "action": "stop",
                "passed": self.terminal
            }

        if worker not in self.workers:

            if (
                self.index != -1
                or len(self.workers) >= TOTAL_WORKERS
            ):
                return {"action": "stop"}

            shard_count = sum(
                rank % SHARDS == shard
                for rank in self.workers.values()
            )

            if shard_count >= TOTAL_WORKERS // SHARDS:
                return {"action": "stop"}

            self.workers[worker] = SHARDS * shard_count + shard

            emit(
                "WORKER_REGISTERED",
                count=len(self.workers),
                expected=TOTAL_WORKERS
            )

        self.tick()

        if self.index < 0:
            return {"action": "idle"}

        if (
            self.workers[worker] not in STAGES[self.index]
            or worker in self.reports
        ):
            return {"action": "idle"}

        rank = self.workers[worker]
        job = STAGES[self.index][rank]

        if rank not in self.assigned_ranks:

            self.assigned_ranks.add(rank)

            emit(
                "STAGE_WORKER_ASSIGNED",
                stage=self.index + 1,
                rank=rank,
                shard=shard,
                users=job["users"],
                streams=job["streams"]
            )

        if (
            job.get("members")
            and type(published_stage) is int
            and published_stage == self.index
            and worker not in self.published_workers
        ):
            self.published_workers.add(worker)

            emit(
                "PUBLICATION_WORKER_READY",
                stage=self.index + 1,
                ready=len(self.published_workers),
                expected=len(STAGES[self.index])
            )

        published_ready = (
            len(self.published_workers)
            == len(STAGES[self.index])
        )

        if (
            job.get("members")
            and published_ready
            and worker in self.published_workers
            and type(topology_stage) is int
            and topology_stage == self.index
            and worker not in self.topology_workers
        ):
            self.topology_workers.add(worker)

            emit(
                "TOPOLOGY_WORKER_READY",
                stage=self.index + 1,
                ready=len(self.topology_workers),
                expected=len(STAGES[self.index])
            )

        topology_ready = (
            not job.get("members")
            or len(self.topology_workers)
                == len(STAGES[self.index])
        )

        if (
            topology_ready
            and type(ready_stage) is int
            and ready_stage == self.index
        ):
            if worker not in self.ready_workers:

                self.ready_workers.add(worker)

                emit(
                    "MEDIA_WORKER_READY",
                    stage=self.index + 1,
                    ready=len(self.ready_workers),
                    expected=len(STAGES[self.index])
                )

            if (
                not self.start
                and len(self.ready_workers)
                == len(STAGES[self.index])
            ):
                self.start = (
                    int(time.time()) + START_LEAD
                )

                self.deadline = (
                    self.start + DURATION + STAGE_FINISH_GRACE
                )

                emit(
                    "STAGE_MEASUREMENT_START",
                    stage=self.index + 1,
                    profile=PROFILE_NAMES[self.index],
                    mode=MODE,
                    start=self.start,
                    duration=DURATION,
                    preparation_seconds=(
                        int(time.time()) - self.join_start
                    )
                )

        if (
            job.get("members")
            and self.start
            and worker in self.ready_workers
            and type(measured_stage) is int
            and measured_stage == self.index
            and time.time() >= self.start + DURATION
        ):
            self.measured_workers.add(worker)

        release = (
            len(self.measured_workers)
            == len(STAGES[self.index])
        )

        pending_cleanup = [
            r for name, r in self.workers.items()
            if name not in self.reports
            and r in STAGES[self.index]
        ]

        cleanup_allowed = (
            release
            and cleanup_turn(
                rank, pending_cleanup, SHARDS
            )
        )

        return {
            "action": "run",
            "cleanup_allowed": cleanup_allowed,
            "release": release,
            "topology_ready": topology_ready,
            "published_ready": published_ready,
            "stage": self.index,
            "profile": PROFILE_NAMES[self.index],
            "start": self.start,
            "prepare_deadline": self.prepare_deadline,
            "join_at": (
                self.join_start
                + (
                    COHORT_START_LEAD
                    if secure_mode == "true"
                    else (
                        (7 if job.get("members") else 2)
                        * (rank // SHARDS)
                        + rank % SHARDS
                    )
                )
            ),
            **job
        }

    def report(self, worker, data):

        self.tick()

        if self.terminal is not None:
            return {"action": "stop"}

        stage = data.get("stage")

        if (
            worker in self.workers
            and type(stage) is int
            and data.get("shard")
                == self.workers[worker] % SHARDS
            and (worker, stage)
                in self.accepted_reports
        ):
            return {"action": "accepted"}

        if (
            worker not in self.workers
            or self.index < 0
            or data.get("stage") != self.index
            or data.get("shard") != (
                self.workers[worker] % SHARDS
            )
            or self.workers[worker] not in STAGES[self.index]
        ):
            return {"action": "reject"}

        if worker in self.reports:
            return {"action": "accepted"}

        result = data.get("result") or {}

        job = STAGES[self.index][self.workers[worker]]

        streams = job["streams"]

        media_ok = (
            result.get("packets_received", 0) > 0
            and result.get("bytes_received", 0) > 0
            if streams else (
                result.get("packets_received") == 0
                and result.get("bytes_received") == 0
                and result.get("packets_lost") == 0
            )
        )

        passed = (
            self.start > 0
            and worker in self.ready_workers
            and data.get("exit_code") == 0
            and data.get("windows") == (
                DURATION // INTERVAL
            )
            and data.get("cleanup") is True
            and data.get("exit_ready") is True
            and data.get("watchdog", False) is False
            and result.get("pass") is True
            and result.get("windows") == DURATION // INTERVAL
            and result.get("members") == job.get("members")
            and (
                not job.get("members")
                or len(self.measured_workers)
                    == len(STAGES[self.index])
            )
            and result.get("rooms") == job["rooms"]
            and result.get("users_per_room") == (
                job["users_per_room"]
            )
            and result.get("speakers_per_room") == (
                job["speakers_per_room"]
            )
            and result.get("connected") == job["users"]
            and result.get("published") == job["speakers"]
            and result.get("observed_streams") == streams
            and result.get("expected_streams") == streams
            and result.get("reconnects") == 0
            and result.get("disconnects") == 0
            and media_ok
            and 0 <= result.get("loss_pct", 101) <= 1
            and 0 <= result.get(
                "max_jitter_ms", 999
            ) <= 100
        )

        self.reports[worker] = data

        self.accepted_reports.add(
            (worker, self.index)
        )

        emit(
            "STAGE_WORKER_RESULT",
            stage=self.index + 1,
            passed=passed,
            completed=len(self.reports),
            expected=len(STAGES[self.index]),
            rank=self.workers[worker],
            shard=self.workers[worker] % SHARDS,
            attempts=data.get("attempts", 1),
            failure_phase=data.get("failure_phase"),
            watchdog=data.get("watchdog", False),
            cleanup=data.get("cleanup", False),
            exit_ready=data.get("exit_ready", False),
            cpu_peak=data.get("cpu_peak"),
            memory_mb=data.get("memory_mb")
        )

        if not passed:
            self.failed_workers.add(
                self.workers[worker]
            )

            if not self.start or (
                job.get("members")
                and len(self.measured_workers)
                    != len(STAGES[self.index])
            ):
                self.stop(False, "WORKER_MEDIA_FAILURE")
                return {"action": "accepted"}

        if len(self.reports) == len(STAGES[self.index]):

            if self.failed_workers:

                emit(
                    "STAGE_FAILED",
                    stage=self.index + 1,
                    completed=len(self.reports),
                    failed_ranks=sorted(self.failed_workers)
                )

                self.stop(False, "WORKER_MEDIA_FAILURE")

                return {"action": "accepted"}

            results = [
                x["result"]
                for x in self.reports.values()
            ]

            packets = sum(
                x["packets_received"] for x in results
            )

            lost = sum(
                x["packets_lost"] for x in results
            )

            emit(
                "STAGE_PASS",
                profile=PROFILE_NAMES[self.index],
                rooms=sum(
                    j["rooms"]
                    for j in STAGES[self.index].values()
                ),
                users=sum(
                    j["users"]
                    for j in STAGES[self.index].values()
                ),
                speakers=sum(
                    j["speakers"]
                    for j in STAGES[self.index].values()
                ),
                streams=sum(
                    j["streams"]
                    for j in STAGES[self.index].values()
                ),
                packets=packets,
                preparation_retries=sum(
                    max(0, x.get("attempts", 1) - 1)
                    for x in self.reports.values()
                ),
                loss_pct=round(
                    100 * lost / max(1, packets + lost),
                    4
                ),
                jitter_ms=max(
                    x["max_jitter_ms"] for x in results
                ),
                reconnects=0,
                disconnects=0
            )

            self.advance()

        return {"action": "accepted"}

def controller():

    state = Coordinator()

    class Server(http.server.HTTPServer):
        address_family = socket.AF_INET6

        def get_request(self):
            conn, addr = super().get_request()
            conn.settimeout(3)
            return conn, addr

    class Handler(http.server.BaseHTTPRequestHandler):

        def log_message(self, *args):
            pass

        def do_POST(self):

            try:
                supplied = self.headers.get(
                    "Authorization", ""
                )

                if not hmac.compare_digest(
                    supplied, "Bearer " + AUTH
                ):
                    self.send_error(403)
                    return

                size = int(
                    self.headers.get("Content-Length", 0)
                )

                if not 0 < size <= 16384:
                    self.send_error(400)
                    return

                data = json.loads(self.rfile.read(size))

                worker = data["worker"]

                if (
                    data.get("run") != RUN
                    or not re.fullmatch(
                        r"[a-zA-Z0-9_-]{8,100}", worker
                    )
                ):
                    self.send_error(400)
                    return

                if self.path == "/poll":
                    result = state.poll(
                        worker,
                        data.get("shard"),
                        data.get("ready_stage"),
                        data.get("measured_stage"),
                        data.get("topology_stage"),
                        data.get("published_stage")
                    )

                elif self.path == "/report":
                    result = state.report(worker, data)

                else:
                    self.send_error(404)
                    return

                body = json.dumps(result).encode()

                self.send_response(200)
                self.send_header(
                    "Content-Type", "application/json"
                )
                self.send_header(
                    "Content-Length", str(len(body))
                )
                self.end_headers()
                self.wfile.write(body)

            except Exception:
                self.send_error(400)

    server = Server(("::", PORT), Handler)
    server.timeout = 1

    emit(
        "COORDINATOR_READY",
        workers=TOTAL_WORKERS,
        shards=SHARDS,
        profiles=PROFILE_NAMES,
        mode=MODE,
        duration=DURATION,
        interval=INTERVAL
    )

    while True:

        server.handle_request()
        state.tick()

        if (
            state.terminal is not None
            and time.time() - state.finished > 45
        ):
            break

    server.server_close()

    sys.exit(0 if state.terminal else 1)

def worker():

    identity = os.environ["RAILWAY_REPLICA_ID"]

    shard = int(os.environ["LOAD_SHARD"])

    if not 0 <= shard < SHARDS:
        raise RuntimeError("Invalid SFU shard")

    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({})
    )

    def call(path, **payload):

        data = json.dumps({
            "run": RUN,
            "worker": identity,
            "shard": shard,
            **payload
        }).encode()

        request = urllib.request.Request(
            ENDPOINT + path,
            data=data,
            headers={
                "Authorization": "Bearer " + AUTH,
                "Content-Type": "application/json"
            }
        )

        with opener.open(request, timeout=4) as response:
            return json.loads(response.read())

    def resource_sample():

        try:
            cpu = Path(
                "/sys/fs/cgroup/cpu.stat"
            ).read_text()

            values = dict(
                line.split() for line in cpu.splitlines()
            )

            memory = int(Path(
                "/sys/fs/cgroup/memory.current"
            ).read_text())

            return (
                time.monotonic(),
                int(values["usage_usec"]),
                memory
            )

        except (OSError, ValueError, KeyError):
            return None

    def run_stage(job, attempt):

        tempdir = tempfile.TemporaryDirectory(
            prefix="lidya-load-"
        )

        start_file = Path(
            tempdir.name
        ) / "start"

        ready_file = Path(
            tempdir.name
        ) / "ready.json"

        release_file = Path(
            tempdir.name
        ) / "release"

        published_file = Path(
            tempdir.name
        ) / "published.json"

        publish_release = Path(
            tempdir.name
        ) / "publish-release"

        topology_file = Path(
            tempdir.name
        ) / "topology.json"

        stabilize_file = Path(
            tempdir.name
        ) / "stabilize"

        measurement_file = (
            Path(tempdir.name) / "measurement.json"
        )

        cleanup_turn_file = (
            Path(tempdir.name) / "cleanup-turn"
        )

        cleanup_file = Path(tempdir.name) / "cleanup"
        exit_file = Path(tempdir.name) / "exit-ready"

        measure_start = 0

        cutoff = preparation_cutoff(
            job, time.time()
        )

        emit(
            "WORKER_ATTEMPT_START",
            stage=job["stage"] + 1,
            rank=job["rank"],
            shard=shard,
            attempt=attempt,
            users=job["users"],
            streams=job["streams"]
        )

        env = os.environ.copy()

        env.update({
            "LOAD_ENABLED": "true",
            "LOAD_COHORT_RUN_ID": RUN,
            "LOAD_CLEANUP_RELEASE_FILE": str(
                cleanup_turn_file
            ),
            "LOAD_CLEANUP_FILE": str(cleanup_file),
            "LOAD_EXIT_FILE": str(exit_file),
            "LOAD_MEASUREMENT_FILE": str(measurement_file),
            "LOAD_MEASUREMENT_OFFSET": str(
                1.9 * job["rank"] / max(1, TOTAL_WORKERS - 1)
            ),
            "LOAD_ROOMS": str(job["rooms"]),
            "LOAD_USERS": str(job["users_per_room"]),
            "LOAD_SPEAKERS": str(
                job["speakers_per_room"]
            ),
            "LOAD_DURATION": str(DURATION),
            "LOAD_INTERVAL": str(INTERVAL),
            "LOAD_START_FILE": str(start_file),
            "LOAD_READY_FILE": str(ready_file),
            "LOAD_READY_DEADLINE": str(cutoff),
            "LOAD_RUN_ID": (
                RUN + "-" + str(job["stage"])
                + "-a" + str(attempt)
            ),
            "LOAD_START_EPOCH": str(
                job["prepare_deadline"]
            ),
            "LOAD_JOIN_EPOCH": str(job["join_at"]),
            "LOAD_COHORT_RANK": str(job["rank"]),
            "LOAD_MEMBERS": json.dumps(job.get("members")),
            "LOAD_SHARED_ROOM_SCOPE": (
                RUN + ":" + str(job["stage"])
                + ":" + str(shard)
            ),
            "LOAD_RELEASE_FILE": str(release_file),
            "LOAD_TOPOLOGY_FILE": str(topology_file),
            "LOAD_PUBLISHED_FILE": str(published_file),
            "LOAD_PUBLISH_RELEASE_FILE": str(publish_release),
            "LOAD_STABILIZE_FILE": str(stabilize_file)
        })

        state = {
            "windows": 0,
            "logged_windows": 0,
            "ready": False,
            "topology": False,
            "published": False,
            "watchdog": False,
            "failure_phase": None,
            "result": {},
            "cleanup": False,
            "exit_ready": False
        }

        process = subprocess.Popen(
            [sys.executable, "-u", "worker.py"],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1
        )

        def read_output():

            for line in process.stdout:

                line = line.strip()

                if line.startswith("WINDOW "):
                    state["logged_windows"] += 1

                    print(
                        line,
                        "rank", job["rank"],
                        "shard", shard,
                        flush=True
                    )

                elif line.startswith("SENDER_WINDOW "):

                    print(
                        line,
                        "rank", job["rank"],
                        "shard", shard,
                        flush=True
                    )

                elif line.startswith("LOAD_FAILURE "):

                    match = re.fullmatch(
                        r"LOAD_FAILURE "
                        r"(CONNECT|PUBLISH|SUBSCRIBE|BARRIER|MEASURE)"
                        r" connected (\d+)"
                        r" published (\d+)"
                        r" observed (\d+)"
                        r" expected (\d+)"
                        r" reconnects (\d+)"
                        r" disconnects (\d+)",
                        line
                    )

                    if match:

                        state["failure_phase"] = match[1]

                        emit(
                            "WORKER_FAILURE",
                            rank=job["rank"],
                            shard=shard,
                            stage=job["stage"] + 1,
                            attempt=attempt,
                            phase=match[1],
                            connected=int(match[2]),
                            published=int(match[3]),
                            observed=int(match[4]),
                            expected=int(match[5]),
                            reconnects=int(match[6]),
                            disconnects=int(match[7])
                        )

                elif line.startswith((
                    "LOAD_FAILURE_DETAIL ",
                    "CLEANUP_PROGRESS ",
                    "CLEANUP_QUEUE_WAIT ",
                    "CLEANUP_QUEUE_TIMEOUT ",
                    "COHORT_JOIN_ERROR ",
                    "COHORT_SLOT_MISSED",
                    "COHORT_OVERLOAD_RETRY",
                    "MEDIA_WINDOW_FAILED ",
                    "PUBLISH_ERROR_TYPES",
                    "NATIVE_SUBSCRIPTION_PROGRESS",
                    "SHARED_SUBSCRIPTIONS_VERIFIED",
                    "PUBLICATION_BARRIER_RELEASED"
                )):
                    print(
                        line,
                        "rank", job["rank"],
                        "shard", shard,
                        flush=True
                    )

                elif line == "MEDIA_READY":
                    pass

                elif line.startswith("LOAD_RESULT "):

                    pass

                elif line == "WORKER_CLEANUP_COMPLETE":
                    state["cleanup"] = True

                elif line == "WORKER_EXIT_READY":
                    state["exit_ready"] = True

                elif line.startswith((
                    "CONNECTED ",
                    "PUBLISHED ",
                    "SHARED_TOPOLOGY_READY",
                    "RTP_PREPARATION ",
                    "RTP_BASELINE ",
                    "MEASUREMENT_START "
                )):
                    print(line, flush=True)

        reader = threading.Thread(
            target=read_output, daemon=True
        )

        reader.start()

        def refresh_readiness():

            if state["ready"]:
                return

            if read_readiness(
                ready_file, job, cutoff
            ):

                state["ready"] = True

                emit(
                    "WORKER_MEDIA_READY",
                    rank=job["rank"],
                    shard=shard,
                    stage=job["stage"] + 1,
                    attempt=attempt,
                    source="atomic_file"
                )

        def refresh_measurement():

            result = read_measurement(
                measurement_file,
                job,
                DURATION // INTERVAL
            )

            if result is None:
                return

            if not state["result"]:

                emit(
                    "ATOMIC_MEASUREMENT_RECEIVED",
                    rank=job["rank"],
                    shard=shard,
                    stage=job["stage"] + 1,
                    windows=result["windows"],
                    passed=result["pass"],
                    jitter_ms=result["max_jitter_ms"],
                    loss_pct=result["loss_pct"],
                    first_bad_window=result.get(
                        "first_bad_window"
                    )
                )

            state["result"] = result
            state["windows"] = result["windows"]

        previous = resource_sample()
        peak_cpu = 0.0
        peak_memory = 0
        last_contact = time.monotonic()

        try:

            while process.poll() is None:

                time.sleep(2)

                current = resource_sample()

                if current:

                    peak_memory = max(
                        peak_memory, current[2]
                    )

                    if previous:

                        dt = current[0] - previous[0]

                        if dt > 0:
                            peak_cpu = max(
                                peak_cpu,
                                (current[1] - previous[1])
                                / 1000000 / dt
                            )

                    previous = current

                refresh_readiness()
                refresh_measurement()

                if (
                    job.get("members")
                    and not state["published"]
                    and read_readiness(
                        published_file, job, cutoff,
                        require_streams=False
                    )
                ):
                    state["published"] = True

                if (
                    job.get("members")
                    and not state["topology"]
                    and read_readiness(
                        topology_file, job, cutoff
                    )
                ):
                    state["topology"] = True

                try:
                    reply = call(
                        "/poll",
                        ready_stage=(
                            job["stage"]
                            if state["ready"] else None
                        ),
                        published_stage=(
                            job["stage"]
                            if state["published"] else None
                        ),
                        topology_stage=(
                            job["stage"]
                            if state["topology"] else None
                        ),
                        measured_stage=(
                            job["stage"]
                            if (
                                job.get("members")
                                and state["ready"]
                                and state["result"]
                                and state["windows"]
                                    == DURATION // INTERVAL
                            )
                            else None
                        )
                    )

                    last_contact = time.monotonic()

                    if reply["action"] == "stop":
                        break

                    if (
                        reply.get("published_ready") is True
                        and state["published"]
                        and job.get("members")
                        and reply.get("stage") == job["stage"]
                        and not publish_release.exists()
                    ):
                        temporary = publish_release.with_suffix(
                            ".tmp"
                        )
                        temporary.write_text("ready")
                        temporary.replace(publish_release)

                    if (
                        reply.get("topology_ready") is True
                        and job.get("members")
                        and state["topology"]
                        and reply.get("stage") == job["stage"]
                        and not stabilize_file.exists()
                    ):
                        temporary = stabilize_file.with_suffix(
                            ".tmp"
                        )
                        temporary.write_text("ready")
                        temporary.replace(stabilize_file)

                    if (
                        reply.get("cleanup_allowed") is True
                        and reply.get("stage") == job["stage"]
                        and not cleanup_turn_file.exists()
                    ):
                        temporary = cleanup_turn_file.with_suffix(
                            ".tmp"
                        )
                        temporary.write_text("ready")
                        temporary.replace(cleanup_turn_file)

                        emit(
                            "CLEANUP_QUEUE_GRANTED",
                            rank=job["rank"],
                            shard=shard
                        )

                    if (
                        reply.get("release") is True
                        and reply.get("stage") == job["stage"]
                        and not release_file.exists()
                    ):
                        temporary = release_file.with_suffix(
                            ".tmp"
                        )
                        temporary.write_text("released")
                        temporary.replace(release_file)

                    if (
                        reply["action"] == "run"
                        and reply.get("stage") == job["stage"]
                        and state["ready"]
                        and reply.get("start", 0) > 0
                        and not measure_start
                    ):
                        measure_start = int(reply["start"])

                        temporary = start_file.with_suffix(
                            ".tmp"
                        )

                        temporary.write_text(
                            str(measure_start)
                        )

                        temporary.replace(start_file)

                except Exception:
                    pass

                refresh_readiness()

                if (
                    not measure_start
                    and watchdog_expired(
                        state, cutoff, time.time()
                    )
                ):

                    state["watchdog"] = True

                    emit(
                        "WORKER_PREPARATION_WATCHDOG",
                        stage=job["stage"] + 1,
                        rank=job["rank"],
                        shard=shard,
                        attempt=attempt
                    )

                    break

                if (
                    time.monotonic() - last_contact > 25
                    or time.time() > (
                        measure_start + DURATION + WORKER_FINISH_GRACE
                        if measure_start else
                        job["prepare_deadline"] + 15
                    )
                ):
                    break

        finally:

            if process.poll() is None:
                process.terminate()

                try:
                    process.wait(
                        timeout=(
                            CLEANUP_GRACE
                            if measure_start
                            else PREPARATION_CLEANUP_GRACE
                        )
                    )
                except subprocess.TimeoutExpired:

                    process.kill()
                    process.wait()

                    state["forced_kill"] = True

                    emit(
                        "WORKER_FORCED_KILL",
                        stage=job["stage"] + 1,
                        rank=job["rank"],
                        shard=shard,
                        attempt=attempt
                    )

            reader.join(timeout=10)

            refresh_readiness()
            refresh_measurement()

            state["cleanup"] = verified_marker(
                cleanup_file
            )

            state["exit_ready"] = (
                process.returncode == 0
                and verified_marker(exit_file)
            )

            if (
                reader.is_alive()
                or state.get("forced_kill")
            ):
                state["cleanup"] = False

            emit(
                "WORKER_ATTEMPT_END",
                stage=job["stage"] + 1,
                rank=job["rank"],
                shard=shard,
                attempt=attempt,
                exit_code=process.returncode,
                ready=state["ready"],
                cleanup=state["cleanup"],
                exit_ready=state["exit_ready"],
                watchdog=state["watchdog"],
                windows=state["windows"],
                phase=state["failure_phase"]
            )

            tempdir.cleanup()

        return {
            "stage": job["stage"],
            "attempts": attempt,
            "exit_code": process.returncode,
            "cpu_peak": round(peak_cpu, 3),
            "memory_mb": round(
                peak_memory / 1000000, 1
            ),
            **state
        }

    deadline = time.monotonic() + HARD_TIMEOUT + 150
    completed = set()

    while time.monotonic() < deadline:

        try:
            job = call("/poll")
        except Exception:
            time.sleep(3)
            continue

        action = job["action"]

        if action == "stop":
            emit("AUTO_WORKER_STOPPED")
            return

        if (
            action == "run"
            and job["stage"] not in completed
        ):

            attempt = 1

            report = run_stage(job, attempt)

            while retry_allowed(
                report, job, attempt, time.time()
            ):

                time.sleep(2)

                try:
                    fresh = call("/poll")
                except Exception:
                    break

                if (
                    fresh.get("action") != "run"
                    or fresh.get("stage") != job["stage"]
                    or fresh.get("start")
                    or not retry_allowed(
                        report, fresh, attempt, time.time()
                    )
                ):
                    break

                job = fresh
                attempt += 1

                emit(
                    "WORKER_PREP_RETRY",
                    rank=job["rank"],
                    shard=shard,
                    stage=job["stage"] + 1,
                    attempt=attempt
                )

                report = run_stage(job, attempt)

            acknowledged = False

            for _ in range(8):

                try:
                    reply = call("/report", **report)

                    acknowledged = reply["action"] in (
                        "accepted", "stop"
                    )

                    if acknowledged:
                        break

                except Exception:
                    time.sleep(2)

            if not acknowledged:
                raise RuntimeError("Report delivery failed")

            completed.add(job["stage"])

        time.sleep(2)

    raise RuntimeError("Auto worker hard timeout")

if __name__ == "__main__":

    role = os.environ["LOAD_ROLE"]

    if role == "coordinator":
        controller()

    elif role == "worker":
        worker()

    else:
        raise RuntimeError("Invalid load role")
