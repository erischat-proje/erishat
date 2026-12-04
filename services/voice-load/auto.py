import hashlib
import hmac
import http.server
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

STAGES = (1, 5, 10, 25, 50)
TOTAL_WORKERS = 50
DURATION = 120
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

AUTH = hmac.new(
    os.environ["LIVEKIT_API_SECRET"].encode(),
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
        self.reports = {}
        self.index = -1
        self.start = 0
        self.join_start = 0
        self.deadline = time.time() + 720
        self.terminal = None
        self.finished = 0
        self.hard_deadline = time.time() + 2700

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
        self.join_start = int(time.time())
        warmup = max(
            75, 2 * (STAGES[self.index] - 1) + 60
        )
        self.start = self.join_start + warmup
        self.deadline = self.start + 190

        emit(
            "STAGE_START",
            stage=self.index + 1,
            rooms=STAGES[self.index],
            users=STAGES[self.index] * 10,
            streams=STAGES[self.index] * 90,
            start=self.start
        )

    def tick(self):

        if self.terminal is not None:
            return

        if time.time() > self.hard_deadline:
            self.stop(False, "HARD_TIMEOUT")

        elif time.time() > self.deadline:
            self.stop(False, "STAGE_TIMEOUT")

        elif (
            self.index == -1
            and len(self.workers) == TOTAL_WORKERS
        ):
            self.advance()

    def poll(self, worker, shard):

        if type(shard) is not int or shard not in (0, 1):
            return {"action": "stop"}

        if (
            worker in self.workers
            and self.workers[worker] % 2 != shard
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
                rank % 2 == shard
                for rank in self.workers.values()
            )

            if shard_count >= TOTAL_WORKERS // 2:
                return {"action": "stop"}

            self.workers[worker] = 2 * shard_count + shard

            emit(
                "WORKER_REGISTERED",
                count=len(self.workers),
                expected=TOTAL_WORKERS
            )

        self.tick()

        if self.index < 0:
            return {"action": "idle"}

        if (
            self.workers[worker] >= STAGES[self.index]
            or worker in self.reports
        ):
            return {"action": "idle"}

        return {
            "action": "run",
            "stage": self.index,
            "start": self.start,
            "join_at": (
                self.join_start
                + 2 * self.workers[worker]
            )
        }

    def report(self, worker, data):

        self.tick()

        if self.terminal is not None:
            return {"action": "stop"}

        if (
            worker not in self.workers
            or self.index < 0
            or data.get("stage") != self.index
            or self.workers[worker] >= STAGES[self.index]
        ):
            return {"action": "reject"}

        if worker in self.reports:
            return {"action": "accepted"}

        result = data.get("result") or {}

        passed = (
            data.get("exit_code") == 0
            and data.get("windows") == 12
            and data.get("cleanup") is True
            and result.get("pass") is True
            and result.get("connected") == 10
            and result.get("published") == 10
            and result.get("observed_streams") == 90
            and result.get("expected_streams") == 90
            and result.get("reconnects") == 0
            and result.get("disconnects") == 0
            and result.get("packets_received", 0) > 0
            and result.get("bytes_received", 0) > 0
            and 0 <= result.get("loss_pct", 101) <= 1
            and 0 <= result.get(
                "max_jitter_ms", 999
            ) <= 100
        )

        self.reports[worker] = data

        emit(
            "STAGE_WORKER_RESULT",
            stage=self.index + 1,
            passed=passed,
            completed=len(self.reports),
            expected=STAGES[self.index],
            cpu_peak=data.get("cpu_peak"),
            memory_mb=data.get("memory_mb")
        )

        if not passed:
            self.stop(False, "WORKER_MEDIA_FAILURE")

        elif len(self.reports) == STAGES[self.index]:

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
                rooms=STAGES[self.index],
                users=STAGES[self.index] * 10,
                streams=STAGES[self.index] * 90,
                packets=packets,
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
                        worker, data.get("shard")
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

    emit("COORDINATOR_READY", workers=TOTAL_WORKERS)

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

    if shard not in (0, 1):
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

    def run_stage(job):

        env = os.environ.copy()

        env.update({
            "LOAD_ENABLED": "true",
            "LOAD_ROOMS": "1",
            "LOAD_DURATION": str(DURATION),
            "LOAD_RUN_ID": RUN + "-" + str(job["stage"]),
            "LOAD_START_EPOCH": str(job["start"]),
            "LOAD_JOIN_EPOCH": str(job["join_at"])
        })

        state = {
            "windows": 0,
            "result": {},
            "cleanup": False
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
                    state["windows"] += 1
                    print(line, flush=True)

                elif line.startswith("LOAD_RESULT "):

                    try:
                        state["result"] = json.loads(
                            line.split(" ", 1)[1]
                        )
                    except ValueError:
                        pass

                elif line == "WORKER_CLEANUP_COMPLETE":
                    state["cleanup"] = True

                elif line.startswith((
                    "CONNECTED ",
                    "PUBLISHED ",
                    "RTP_BASELINE ",
                    "MEASUREMENT_START "
                )):
                    print(line, flush=True)

        reader = threading.Thread(
            target=read_output, daemon=True
        )

        reader.start()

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

                try:
                    reply = call("/poll")
                    last_contact = time.monotonic()

                    if reply["action"] == "stop":
                        break

                except Exception:
                    pass

                if (
                    time.monotonic() - last_contact > 25
                    or time.time() > job["start"] + 180
                ):
                    break

        finally:

            if process.poll() is None:
                process.terminate()

                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()

            reader.join(timeout=5)

        return {
            "stage": job["stage"],
            "exit_code": process.returncode,
            "cpu_peak": round(peak_cpu, 3),
            "memory_mb": round(
                peak_memory / 1000000, 1
            ),
            **state
        }

    deadline = time.monotonic() + 2850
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

            report = run_stage(job)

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
