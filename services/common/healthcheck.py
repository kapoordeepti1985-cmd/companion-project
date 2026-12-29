"""Docker runs this every 10 seconds in each service (deploy/docker-compose.yml).

Docker restarts a service that has stopped, but not one that still runs and no longer answers. So after about two
minutes without an answer this stops the service itself, and Docker starts it again. Only a service that has already
answered once is stopped: on a small server the start alone can take minutes."""
import os
import signal
import sys
import urllib.request

LIMIT = 9   # checks in a row, each up to 10 seconds apart and 4 seconds long
STATE = "/tmp/health-misses"   # empty again after every restart


def stop_service():
    me = os.getpid()
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                if int(pid) not in (1, me) and b"uvicorn" in f.read():
                    os.kill(int(pid), signal.SIGKILL)
        except OSError:
            pass


def main() -> int:
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{os.environ['PORT']}/health", timeout=4)
        with open(STATE, "w") as f:
            f.write("0")
        return 0
    except Exception as e:
        try:
            with open(STATE) as f:
                misses = int(f.read() or 0) + 1
        except (OSError, ValueError):   # it has never answered: still starting
            return 1
        with open(STATE, "w") as f:
            f.write(str(misses))
        if misses >= LIMIT:
            try:
                with open("/proc/1/fd/2", "w") as out:   # the service's own log
                    out.write(f"{os.environ.get('SERVICE', 'service')} has not answered {misses} health checks in a row "
                              f"({type(e).__name__}): restarting it\n")
            except OSError:
                pass
            stop_service()
        return 1


if __name__ == "__main__":
    sys.exit(main())
