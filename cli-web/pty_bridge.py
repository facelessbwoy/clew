#!/usr/bin/env python3
"""Minimal POSIX PTY bridge for streaming a real interactive CLI over stdio.

Usage:
  pty_bridge.py <cols> <rows> <cwd> <cmd> [args...]

Channels:
  fd 0 (stdin)   -> raw bytes forwarded verbatim to the PTY master
  fd 1 (stdout)  -> raw bytes forwarded verbatim from the PTY master
  fd 2 (stderr)  -> bridge lifecycle diagnostics
  fd 3 (control) -> optional JSON-line control pipe, e.g. {"type":"resize","cols":120,"rows":36}
"""

import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import time


def set_winsize(fd: int, rows: int, cols: int) -> None:
    rows = max(10, min(120, int(rows)))
    cols = max(20, min(300, int(cols)))
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def has_fd(fd: int) -> bool:
    try:
        os.fstat(fd)
        return True
    except OSError:
        return False


def main() -> int:
    if len(sys.argv) < 5:
        sys.stderr.write("Usage: pty_bridge.py <cols> <rows> <cwd> <cmd> [args...]\n")
        return 2

    cols = int(sys.argv[1])
    rows = int(sys.argv[2])
    cwd = sys.argv[3]
    cmd = sys.argv[4:]

    master, slave = pty.openpty()
    set_winsize(slave, rows, cols)

    env = os.environ.copy()
    env.setdefault("TERM", "xterm-256color")
    env.setdefault("COLORTERM", "truecolor")

    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdin=slave,
        stdout=slave,
        stderr=slave,
        env=env,
        close_fds=True,
        start_new_session=True,
    )
    os.close(slave)

    stopping = False

    def kill_group(sig: int) -> None:
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            pass
        except OSError:
            pass

    def handle_term(_signum, _frame) -> None:
        nonlocal stopping
        stopping = True
        kill_group(signal.SIGTERM)

    signal.signal(signal.SIGTERM, handle_term)
    signal.signal(signal.SIGINT, handle_term)

    ctrl_fd = 3 if has_fd(3) else None
    ctrl_buf = b""
    stdin_open = True
    stdin_fd = sys.stdin.fileno()
    stdout_fd = sys.stdout.fileno()

    os.set_blocking(master, False)
    os.set_blocking(stdin_fd, False)
    if ctrl_fd is not None:
        os.set_blocking(ctrl_fd, False)

    try:
        while not stopping:
            read_fds = [master]
            if stdin_open:
                read_fds.append(stdin_fd)
            if ctrl_fd is not None:
                read_fds.append(ctrl_fd)

            try:
                ready, _, _ = select.select(read_fds, [], [], 0.25)
            except InterruptedError:
                continue
            except OSError:
                break

            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError as exc:
                    if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                        data = None
                    elif exc.errno == errno.EIO:
                        break
                    else:
                        break
                if data == b"":
                    break
                if data:
                    mv = memoryview(data)
                    written = 0
                    while written < len(mv):
                        try:
                            n = os.write(stdout_fd, mv[written:])
                            written += n
                        except BlockingIOError:
                            select.select([], [stdout_fd], [], 0.1)
                        except BrokenPipeError:
                            stopping = True
                            break

            if stdin_open and stdin_fd in ready:
                try:
                    data = os.read(stdin_fd, 65536)
                except OSError as exc:
                    if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                        data = None
                    else:
                        data = b""
                if data == b"":
                    stdin_open = False
                    stopping = True
                    kill_group(signal.SIGTERM)
                elif data:
                    mv = memoryview(data)
                    written = 0
                    while written < len(mv):
                        try:
                            n = os.write(master, mv[written:])
                            written += n
                        except BlockingIOError:
                            select.select([], [master], [], 0.1)
                        except OSError:
                            stopping = True
                            break

            if ctrl_fd is not None and ctrl_fd in ready:
                try:
                    chunk = os.read(ctrl_fd, 8192)
                except OSError as exc:
                    if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                        chunk = None
                    else:
                        chunk = b""
                if chunk == b"":
                    ctrl_fd = None
                elif chunk:
                    ctrl_buf += chunk
                    while b"\n" in ctrl_buf:
                        line, ctrl_buf = ctrl_buf.split(b"\n", 1)
                        if not line.strip():
                            continue
                        try:
                            msg = json.loads(line.decode("utf-8", "replace"))
                        except Exception:
                            continue
                        mtype = msg.get("type")
                        if mtype == "resize":
                            try:
                                set_winsize(master, msg.get("rows", rows), msg.get("cols", cols))
                                kill_group(signal.SIGWINCH)
                            except OSError:
                                pass
                        elif mtype == "signal":
                            sig_name = msg.get("signal", "")
                            sig_map = {
                                "SIGINT": signal.SIGINT,
                                "SIGTERM": signal.SIGTERM,
                                "SIGHUP": signal.SIGHUP,
                                "SIGWINCH": signal.SIGWINCH,
                            }
                            if sig_name in sig_map:
                                kill_group(sig_map[sig_name])

            if proc.poll() is not None:
                # Drain any remaining output from master before exiting
                drain_end = time.time() + 0.15
                while time.time() < drain_end:
                    r, _, _ = select.select([master], [], [], 0.03)
                    if not r:
                        break
                    try:
                        rem = os.read(master, 65536)
                        if not rem:
                            break
                        os.write(stdout_fd, rem)
                    except OSError:
                        break
                break
    finally:
        if proc.poll() is None:
            kill_group(signal.SIGTERM)
            deadline = time.time() + 1.5
            while proc.poll() is None and time.time() < deadline:
                time.sleep(0.05)
            if proc.poll() is None:
                kill_group(signal.SIGKILL)
                try:
                    proc.wait(timeout=1.0)
                except Exception:
                    pass
        try:
            os.close(master)
        except OSError:
            pass

    code = proc.returncode if proc.returncode is not None else 0
    return code if code >= 0 else (128 - code)


if __name__ == "__main__":
    raise SystemExit(main())
