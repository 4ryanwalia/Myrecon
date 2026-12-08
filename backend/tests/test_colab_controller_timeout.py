"""The worker cell must get a real, long deadline: timeout=0 busy-loops.

jupyter-kernel-client 0.9.0 (pinned by google-colab-cli 0.7.5) turns
timeout=0 into Event.wait(0) + get_msg(timeout=0) in a loop that never
sleeps, so each controller spun a core and starved Render's 0.15 CPU.
Runs without the isolated Colab environment, unlike the SDK tests.
"""
import ast
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import colab_controller as controller  # noqa: E402
from services.colab_recovery import MAX_SESSION_AGE  # noqa: E402


def test_execute_timeout_outlives_the_session_cap():
    assert controller.EXECUTE_TIMEOUT_SECONDS > MAX_SESSION_AGE > 0


def test_execute_code_is_never_called_with_a_zero_or_missing_timeout():
    source = Path(controller.__file__).read_text(encoding="utf-8")
    calls = [n for n in ast.walk(ast.parse(source))
             if isinstance(n, ast.Call) and getattr(n.func, "attr", "") == "execute_code"]
    assert calls, "the controller must run the worker cell"
    for call in calls:
        kw = {k.arg: k.value for k in call.keywords}
        assert "timeout" in kw
        value = kw["timeout"]
        assert not (isinstance(value, ast.Constant) and not value.value), "timeout=0/None spins or never ends"
        assert isinstance(value, ast.Name) and value.id == "EXECUTE_TIMEOUT_SECONDS"
