"""Private processes for the client tests. No workspace services or credentials."""
from contextlib import contextmanager
import os
import secrets
import subprocess as sp
from time import monotonic, sleep


@contextmanager
def postgres():
    password = secrets.token_hex(24)
    container = sp.check_output([
        "docker", "run", "--rm", "-d", "--tmpfs", "/var/lib/postgresql:rw,size=2g",
        "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD", "postgres:18-alpine",
        "-c", "max_connections=200",
    ], env=dict(os.environ, POSTGRES_PASSWORD=password), text=True).strip()
    try:
        def sql(statement, database="postgres"):
            # Keep statements (which can include test account data) off the command line.
            return sp.check_output([
                "docker", "exec", "-i", container, "psql", "-U", "postgres", "-d", database,
                "-XAt", "-v", "ON_ERROR_STOP=1", "-f", "-",
            ], input=statement, text=True).strip()

        deadline = monotonic() + 45
        while sp.run(["docker", "exec", container, "pg_isready", "-qh", "127.0.0.1", "-U", "postgres"]).returncode:
            if monotonic() >= deadline:
                raise RuntimeError("Disposable PostgreSQL did not start")
            sleep(0.2)
        port = sp.check_output(["docker", "port", container, "5432/tcp"], text=True).strip().split(":")[-1]
        yield f"postgres://postgres:{password}@127.0.0.1:{int(port)}", sql
    finally:
        sp.run(["docker", "stop", "-t", "2", container], check=True, stdout=sp.DEVNULL)


class Service:
    def __init__(self, name, url, *, executable, **settings):
        if name != "heya":
            raise ValueError("Expected the media server")
        self.binary = str(executable)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("HEYA_")}
        self.env.update(RUST_LOG="info", HEYA_DATABASE_URL=url, HEYA_METADATA_URL="off", **settings)

    def cli(self, *args, timeout=15):
        result = sp.run([self.binary, *args], env=self.env, text=True, capture_output=True, timeout=timeout)
        if result.returncode:
            raise RuntimeError(f"heya {args[0]} failed with status {result.returncode}: {result.stderr}")
        return result.stdout
