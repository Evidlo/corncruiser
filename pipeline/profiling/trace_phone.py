"""Record a perfetto trace on the phone and summarise the load of the browser.

As a module: load(seconds) -> dict. Command line: claude_sim_trace.py [SECONDS]
"""
import subprocess
import sys

from perfetto.trace_processor import TraceProcessor

CFG = """
buffers { size_kb: 65536 fill_policy: RING_BUFFER }
data_sources { config { name: "linux.ftrace" ftrace_config {
  ftrace_events: "power/gpu_frequency" ftrace_events: "power/cpu_frequency"
  ftrace_events: "power/gpu_work_period" ftrace_events: "sched/sched_switch"
  ftrace_events: "kgsl/kgsl_pwrlevel" ftrace_events: "kgsl/kgsl_pwrstats"
  ftrace_events: "kgsl/kgsl_gpubusy" ftrace_events: "kgsl/kgsl_buslevel" } } }
data_sources { config { name: "linux.process_stats" process_stats_config { scan_all_processes_on_start: true } } }
data_sources { config { name: "android.power" android_power_config { battery_poll_ms: 250
  collect_power_rails: true battery_counters: BATTERY_COUNTER_CURRENT battery_counters: BATTERY_COUNTER_VOLTAGE } } }
duration_ms: %d
"""


def record(seconds, path="/tmp/claude_sim_phone.pftrace"):
    out = subprocess.run(["adb", "-P", "5038", "shell",
                          "perfetto --txt -c - -o /data/misc/perfetto-traces/claude-sim.pftrace"],
                         input=(CFG % int(seconds * 1000)).encode(), capture_output=True)
    if out.returncode:
        print(out.stderr.decode()[-800:])
    data = subprocess.run(["adb", "-P", "5038", "exec-out",
                           "cat /data/misc/perfetto-traces/claude-sim.pftrace"], capture_output=True).stdout
    subprocess.run(["adb", "-P", "5038", "shell", "rm -f /data/misc/perfetto-traces/claude-sim.pftrace"])
    open(path, "wb").write(data)
    return path


if __name__ == "__main__":
    tp = TraceProcessor(trace=record(float(sys.argv[1]) if len(sys.argv) > 1 else 5))
    print("events:", [(r.name, r.n) for r in tp.query(
        "select name, count(*) n from ftrace_event group by name order by n desc limit 12")])
    print("tracks:", [(r.name, r.n, round(r.a or 0, 1)) for r in tp.query(
        "select t.name, count(*) n, avg(c.value) a from counter c join track t on c.track_id = t.id "
        "group by t.name order by n desc limit 40")])
    print("slices:", [(r.name, r.n) for r in tp.query(
        "select t.name, count(*) n from slice s join track t on s.track_id = t.id group by t.name limit 20")])
    print("cpu ms/s by thread:")
    for r in tp.query("""select p.name p, t.name t, sum(s.dur) / 1e6 ms from sched s join thread t using(utid)
            join process p using(upid) where p.name like '%iceraven%' or p.name like '%surfaceflinger%'
            or p.name like '%composer%' group by p.name, t.name order by ms desc limit 16"""):
        print(f"   {r.ms:8.0f}  {r.p[-34:]:34s} {r.t}")
