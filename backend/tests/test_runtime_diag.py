import json

from modules import runtime_diag


def test_snapshot_never_raises_and_is_json():
    data = runtime_diag.snapshot()
    assert isinstance(data, dict)
    json.dumps(data)


def test_cgroup_v2_counters_are_parsed(tmp_path, monkeypatch):
    (tmp_path / "memory.current").write_text("314572800\n")
    (tmp_path / "memory.max").write_text("536870912\n")
    (tmp_path / "memory.stat").write_text("anon 209715200\nfile 104857600\n")
    (tmp_path / "cpu.stat").write_text("usage_usec 12500000\nnr_throttled 42\nthrottled_usec 3300000\n")
    (tmp_path / "cpu.max").write_text("15000 100000\n")
    monkeypatch.setattr(runtime_diag, "_CG", tmp_path)
    data = runtime_diag.cgroup()
    assert data["mem_mb"] == 300 and data["mem_max_mb"] == 512
    assert data["anon_mb"] == 200 and data["file_mb"] == 100
    assert data["cpu_usage_s"] == 12.5 and data["nr_throttled"] == 42 and data["throttled_s"] == 3.3
    assert data["cpu_max"] == "15000 100000"
