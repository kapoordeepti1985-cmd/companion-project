"""Start all eight microservices for local development.

    python run_all.py            # all services, reload off
    python run_all.py --reload   # restart a service when its code changes
    WORKERS=4 python run_all.py  # 4 processes per service (more requests at once)

Each service is its own uvicorn process on its own port, the same way they run in
production. Stop everything with Ctrl+C.
"""
import os
import signal
import subprocess
import sys
import time

SERVICES = [
    ("auth_service", 8001), ("profile_service", 8002), ("match_service", 8003),
    ("chat_service", 8004), ("booking_service", 8005), ("payment_service", 8006),
    ("ai_service", 8007), ("admin_service", 8008),
]


def main() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    host = os.environ.get("HOST", "127.0.0.1")
    reload = "--reload" in sys.argv
    procs = []
    for name, port in SERVICES:
        cmd = [sys.executable, "-m", "uvicorn", f"{name}.main:app", "--host", host, "--port", str(port)]
        # WORKERS=n runs n processes per service (not with --reload; chat stays at 1: live chats live in memory)
        workers = int(os.environ.get("WORKERS", "1"))
        if workers > 1 and not reload and name != "chat_service":
            cmd += ["--workers", str(workers)]
        if reload:
            cmd += ["--reload", "--reload-dir", os.path.join(here, name), "--reload-dir", os.path.join(here, "common")]
        procs.append((name, port, subprocess.Popen(cmd, cwd=here)))
        print(f"started {name} on http://{host}:{port}  (docs at /docs)")
    try:
        while True:
            time.sleep(1)
            for name, port, p in procs:
                if p.poll() is not None:
                    print(f"{name} stopped with code {p.returncode}; stopping the rest")
                    raise KeyboardInterrupt
    except KeyboardInterrupt:
        pass
    finally:
        for _, _, p in procs:
            if p.poll() is None:
                if os.name == "nt":
                    p.terminate()  # Windows has no SIGINT for child processes
                else:
                    p.send_signal(signal.SIGINT)
        for _, _, p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    main()
