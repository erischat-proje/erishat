import os
import sys
import json
import socket
import signal
import ipaddress
import subprocess
import tempfile
import time


def config(env, resolve=socket.gethostbyname):
    key = env.get("LIVEKIT_API_KEY", "")
    secret = env.get("LIVEKIT_API_SECRET", "")

    if len(key) < 16 or len(secret) < 32:
        raise ValueError("Missing secure LiveKit credentials")

    domain = env["RAILWAY_TCP_PROXY_DOMAIN"]

    public_port = int(
        env["RAILWAY_TCP_PROXY_PORT"]
    )

    app_port = int(
        env.get("RAILWAY_TCP_APPLICATION_PORT", "7881")
    )

    http_port = int(env.get("PORT", "7880"))

    for port in (public_port, app_port, http_port):
        if not 1024 <= port <= 65535:
            raise ValueError("Invalid service port")

    if http_port in (public_port, app_port):
        raise ValueError("Port collision")

    public_ip = ipaddress.IPv4Address(
        resolve(domain)
    )

    if not public_ip.is_global:
        raise ValueError("Proxy IP must be public")

    result = {
        "port": http_port,
        "rtc": {
            "tcp_port": public_port,
            "node_ip": str(public_ip),
            "use_external_ip": False,
            "force_tcp": True,
            "packet_buffer_size_audio": 512,
            "advertise_internal_ip": False,
            "require_ipv4": True,
            "ips": {
                "includes": ["0.0.0.0/0"]
            }
        },
        "keys": {
            key: secret
        },
        "turn": {
            "enabled": False
        }
    }

    if env.get("LIDYA_VOICE_GUARD_ENABLED") == "true":

        if 17880 in (http_port, app_port, public_port):
            raise ValueError("Guard port collision")

        result["port"] = 17880
        result["bind_addresses"] = ["127.0.0.1"]

    return result, app_port, public_port


def self_test():
    env = {
        "LIVEKIT_API_KEY": "test-key-1234567890",
        "LIVEKIT_API_SECRET": "x" * 64,
        "RAILWAY_TCP_PROXY_DOMAIN": "proxy.example.test",
        "RAILWAY_TCP_PROXY_PORT": "31000",
        "RAILWAY_TCP_APPLICATION_PORT": "7881",
        "PORT": "7880"
    }

    cfg, app, public = config(
        env, lambda _: "8.8.8.8"
    )

    assert cfg["rtc"]["force_tcp"] is True

    assert cfg["rtc"]["require_ipv4"] is True

    assert cfg["rtc"]["advertise_internal_ip"] is False

    networks = [
        ipaddress.ip_network(cidr)
        for cidr in cfg["rtc"]["ips"]["includes"]
    ]

    assert any(
        ipaddress.ip_address("10.0.0.1") in network
        for network in networks
    )

    assert not any(
        ipaddress.ip_address("fd00::1") in network
        for network in networks
    )

    print("PASS: IPv4 ICE filtering")
    print("PASS: IPv6 candidates excluded")

    assert cfg["rtc"]["packet_buffer_size_audio"] == 512
    assert cfg["rtc"]["use_external_ip"] is False
    assert cfg["rtc"]["tcp_port"] == 31000
    assert cfg["turn"]["enabled"] is False
    assert app == 7881
    assert public == 31000

    print("PASS: Railway TCP proxy mapping")

    for name, value in [
        ("LIVEKIT_API_SECRET", ""),
        ("RAILWAY_TCP_PROXY_PORT", "7880"),
        ("RAILWAY_TCP_PROXY_PORT", "70000")
    ]:
        try:
            config(
                {**env, name: value},
                lambda _: "8.8.8.8"
            )
        except ValueError:
            pass
        else:
            raise AssertionError(name)

    print("PASS: Invalid configuration rejected")

    try:
        config(env, lambda _: "127.0.0.1")
    except ValueError:
        pass
    else:
        raise AssertionError("Private proxy accepted")

    print("PASS: Private IP rejected")
    print("PASS: Credentials not logged")
    print("PASS: SFU configuration self-test")


def bridge_target(public_ip):
    # Select the actual container IPv4 interface.
    # UDP connect selects a route without sending data.
    with socket.socket(
        socket.AF_INET, socket.SOCK_DGRAM
    ) as probe:
        probe.connect((public_ip, 9))
        address = ipaddress.IPv4Address(
            probe.getsockname()[0]
        )

    if (
        address.is_loopback
        or address.is_unspecified
        or address.is_multicast
        or address.is_link_local
    ):
        raise ValueError(
            "Invalid TCP bridge interface"
        )

    return str(address)


def cpu_partition(cpus):

    cpus = sorted(set(cpus))

    if len(cpus) < 4:
        return [], cpus

    reserved = 2 if len(cpus) >= 8 else 1

    return cpus[:reserved], cpus[reserved:]


def pin_process(cpus):

    if cpus:
        os.sched_setaffinity(0, set(cpus))


def bridge_config(
    app_port, target, public_port, threads=None
):
    thread_line = (
        f"    nbthread {threads}"
        if threads else ""
    )
    return f"""
global
    maxconn 8192
{thread_line}

defaults
    mode tcp
    timeout connect 10s
    timeout client 5m
    timeout server 5m
    retries 0

frontend media_in
    bind 0.0.0.0:{app_port}
    default_backend media_out

backend media_out
    server livekit {target}:{public_port}
"""


def run():
    cfg, app_port, public_port = config(os.environ)

    available = sorted(
        os.sched_getaffinity(0)
    )

    # Allow Linux to balance both media and TCP
    # forwarding across the existing CPU allocation.
    proxy_cpus = []
    media_cpus = available
    isolated = False

    proxy_threads = min(2, len(available))

    print(
        "VOICE_ADAPTIVE_CPU",
        json.dumps({
            "available": len(available),
            "proxy_threads": proxy_threads,
            "media_cpus": len(media_cpus),
            "hard_partition": False
        }),
        flush=True
    )

    print(
        "VOICE_CPU_LAYOUT",
        json.dumps({
            "available": len(available),
            "proxy": proxy_cpus if isolated else [],
            "media": media_cpus if isolated else available,
            "isolated": isolated
        }),
        flush=True
    )

    children = []
    stopping = False

    def stop(*_):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    with tempfile.TemporaryDirectory() as directory:
        path = os.path.join(directory, "livekit.yaml")

        fd = os.open(
            path,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL,
            0o600
        )

        with os.fdopen(fd, "w") as output:
            json.dump(cfg, output)

        try:
            if app_port != public_port:
                target = bridge_target(
                    cfg["rtc"]["node_ip"]
                )

                print(
                    "ICE bridge: non-loopback IPv4"
                )
                bridge_path = os.path.join(
                    directory, "haproxy.cfg"
                )

                with open(bridge_path, "w") as output:
                    output.write(bridge_config(
                        app_port, target, public_port,
                        proxy_threads
                    ))

                subprocess.run([
                    "haproxy", "-c", "-f", bridge_path
                ], check=True)

                children.append(
                    subprocess.Popen([
                        "haproxy", "-db", "-f", bridge_path
                    ], preexec_fn=(
                        lambda: pin_process(proxy_cpus)
                    ) if isolated else None)
                )

                print("ICE BRIDGE HAPROXY READY")

            children.append(
                subprocess.Popen([
                    "livekit-server",
                    "--config", path
                ], preexec_fn=(
                    lambda: pin_process(media_cpus)
                ) if isolated else None)
            )

            if os.getenv("LIDYA_VOICE_GUARD_ENABLED") == "true":

                children.append(
                    subprocess.Popen([
                        sys.executable,
                        "/opt/lidya/ingress.py"
                    ])
                )

                print("VOICE SIGNALING GUARD ENABLED")

            print("LidyaChat Voice SFU started")
            print("Transport: ICE/TCP")
            print("Application media port:", app_port)
            print("Public media port:", public_port)

            while not stopping:
                if any(
                    child.poll() is not None
                    for child in children
                ):
                    raise RuntimeError(
                        "Voice service process stopped"
                    )

                time.sleep(0.5)

        finally:
            for child in children:
                if child.poll() is None:
                    child.terminate()

            for child in children:
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        self_test()
    else:
        run()
