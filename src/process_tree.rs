#[cfg(windows)]
use std::process::Stdio;
use std::time::Duration;
use tokio::process::{Child, Command};

const TERMINATE_WAIT: Duration = Duration::from_secs(5);
const REAP_WAIT: Duration = Duration::from_secs(2);

/// Configures a command so its descendants can be terminated as one process tree.
pub fn configure_command(cmd: &mut Command) {
    #[cfg(unix)]
    {
        cmd.process_group(0);
    }
    #[cfg(not(unix))]
    {
        let _ = cmd;
    }
}

/// Owns the platform-specific process-tree handle for a spawned child.
///
/// On Windows the child is assigned to a Job Object with
/// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, so closing the job terminates every
/// process in the tree. On Unix the child is placed in its own process group
/// and the group is signalled with `SIGKILL`.
pub struct ProcessTree {
    #[cfg(unix)]
    pgid: Option<i32>,
    #[cfg(windows)]
    job: Option<usize>,
    #[cfg(windows)]
    pid: Option<u32>,
    #[cfg(not(any(unix, windows)))]
    pid: Option<u32>,
    terminated: bool,
}

impl ProcessTree {
    pub fn attach(child: &Child) -> Self {
        #[cfg(unix)]
        {
            let pgid = child
                .id()
                .and_then(|id| i32::try_from(id).ok())
                .filter(|&id| id > 0);
            Self {
                pgid,
                terminated: false,
            }
        }
        #[cfg(windows)]
        {
            Self::attach_windows(child)
        }
        #[cfg(not(any(unix, windows)))]
        {
            Self {
                pid: child.id(),
                terminated: false,
            }
        }
    }

    #[cfg(windows)]
    fn attach_windows(child: &Child) -> Self {
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };

        let pid = child.id();
        // SAFETY:
        // Operation: `CreateJobObjectW(null, null)`.
        // Contract: the two pointer arguments are optional; null is explicitly
        // permitted for both `lpJobAttributes` and `lpName`. The call returns
        // either a valid job handle owned by this function or null.
        // Evidence: both arguments are `std::ptr::null()` and no Rust
        // references or aliases are created from them.
        // Postcondition: on success the returned handle is uniquely owned here
        // and is closed on every failure path below or by `Drop`.
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return Self {
                job: None,
                pid,
                terminated: false,
            };
        }

        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let info_size = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
        // SAFETY:
        // Operation: `SetInformationJobObject(job, JobObjectExtendedLimitInformation, &info, size)`.
        // Contract: `job` must be a valid job handle; `lpJobObjectInformation`
        // must point to at least `cbJobObjectInformationLength` readable bytes
        // whose layout matches `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` for the
        // requested information class.
        // Evidence: `job` is the non-null handle returned by `CreateJobObjectW`
        // above and has not been closed. `info` is a live, initialized,
        // properly aligned `JOBOBJECT_EXTENDED_LIMIT_INFORMATION`; the pointer
        // is derived from `&info` and the length is exactly `size_of` that
        // type. No code runs between forming the pointer and this call.
        // Postcondition: on success the job has `KILL_ON_JOB_CLOSE`; on failure
        // the handle is still owned and is closed below.
        let set_ok = unsafe {
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                info_size as u32,
            )
        };
        if set_ok == 0 {
            // SAFETY:
            // Operation: `CloseHandle(job)`.
            // Contract: `job` must be a valid handle owned by this function and
            // must not be closed concurrently.
            // Evidence: `job` is the non-null handle from `CreateJobObjectW`;
            // this is the only owner and no other close has occurred.
            // Postcondition: the handle is closed and must not be used again.
            unsafe {
                CloseHandle(job);
            }
            return Self {
                job: None,
                pid,
                terminated: false,
            };
        }

        let Some(process_handle) = child.raw_handle() else {
            // SAFETY:
            // Operation: `CloseHandle(job)`.
            // Contract: `job` must be a valid handle owned by this function and
            // must not be closed concurrently.
            // Evidence: `job` is the non-null handle from `CreateJobObjectW`;
            // this is the only owner and no other close has occurred.
            // Postcondition: the handle is closed and must not be used again.
            unsafe {
                CloseHandle(job);
            }
            return Self {
                job: None,
                pid: None,
                terminated: false,
            };
        };

        // SAFETY:
        // Operation: `AssignProcessToJobObject(job, process_handle)`.
        // Contract: `job` must be a valid job handle with
        // `JOB_OBJECT_ASSIGN_PROCESS` access; `process_handle` must be a valid
        // process handle with `PROCESS_SET_QUOTA` and `PROCESS_TERMINATE`
        // access, and the process must not already be assigned to a job that
        // disallows assignment.
        // Evidence: `job` is the non-null handle from `CreateJobObjectW` and
        // has not been closed. `process_handle` is the live process handle
        // returned by `tokio::process::Child::raw_handle()`, which is `Some`
        // only while the child is running; the handle is owned by the child and
        // remains valid for the duration of this call. No other code runs
        // between obtaining the handle and this call.
        // Postcondition: on success the child and its future descendants belong
        // to the job; on failure the handle is closed below.
        let assign_ok = unsafe { AssignProcessToJobObject(job, process_handle as HANDLE) };
        if assign_ok == 0 {
            // SAFETY:
            // Operation: `CloseHandle(job)`.
            // Contract: `job` must be a valid handle owned by this function and
            // must not be closed concurrently.
            // Evidence: `job` is the non-null handle from `CreateJobObjectW`;
            // this is the only owner and no other close has occurred.
            // Postcondition: the handle is closed and must not be used again.
            unsafe {
                CloseHandle(job);
            }
            return Self {
                job: None,
                pid,
                terminated: false,
            };
        }

        Self {
            job: Some(job as usize),
            pid,
            terminated: false,
        }
    }

    /// Terminates the child and every descendant, then waits for the direct
    /// child to be reaped. Repeated calls are safe and idempotent.
    pub async fn terminate(&mut self, child: &mut Child) -> Result<(), String> {
        if self.terminated {
            return wait_for_child(child).await;
        }

        #[cfg(unix)]
        {
            let mut cleanup_error = None;
            if let Some(pgid) = self.pgid {
                // SAFETY:
                // Operation: `libc::kill(-pgid, SIGKILL)`.
                // Contract: `pid` must be a valid process or process-group ID
                // argument for the host POSIX implementation; a negative value
                // addresses the process group whose ID is `-pid`. The call has
                // no Rust memory-safety preconditions beyond passing a valid
                // integer and signal number.
                // Evidence: `pgid` is `Some` only when `ProcessTree::attach`
                // converted a positive `child.id()` into a positive `i32` and
                // filtered out zero; therefore `-pgid` is a negative `i32`
                // other than `i32::MIN`, addressing the child's own process
                // group. `SIGKILL` is a valid signal constant. No Rust pointer
                // or reference is passed.
                // Postcondition: on success every process in the group has been
                // sent `SIGKILL`; `ESRCH` means the group already has no
                // members and is treated as already terminated.
                let rc = unsafe { libc::kill(-pgid, libc::SIGKILL) };
                if rc != 0 {
                    let err = std::io::Error::last_os_error();
                    if err.raw_os_error() != Some(libc::ESRCH) {
                        cleanup_error = Some(format!(
                            "failed to terminate process group {}: {}",
                            pgid, err
                        ));
                    }
                }
            } else {
                match child.try_wait() {
                    Ok(Some(_)) => {}
                    _ => {
                        if let Err(err) = child.kill().await {
                            cleanup_error =
                                Some(format!("failed to terminate child process: {}", err));
                        }
                    }
                }
            }

            let wait_result = wait_for_child(child).await;
            let result = combine_cleanup_result(cleanup_error, wait_result);
            if result.is_ok() {
                self.pgid = None;
                self.terminated = true;
            }
            result
        }

        #[cfg(windows)]
        {
            self.terminate_windows(child).await
        }

        #[cfg(not(any(unix, windows)))]
        {
            let cleanup_error = match child.kill().await {
                Ok(()) => None,
                Err(err) => Some(format!("failed to terminate child process: {}", err)),
            };
            let wait_result = wait_for_child(child).await;
            let result = combine_cleanup_result(cleanup_error, wait_result);
            if result.is_ok() {
                self.terminated = true;
            }
            result
        }
    }

    #[cfg(windows)]
    async fn terminate_windows(&mut self, child: &mut Child) -> Result<(), String> {
        use windows_sys::Win32::Foundation::HANDLE;
        use windows_sys::Win32::System::JobObjects::TerminateJobObject;

        let mut cleanup_error = None;
        let mut job_terminated = false;

        if let Some(job) = self.job {
            // SAFETY:
            // Operation: `TerminateJobObject(job as HANDLE, 1)`.
            // Contract: `hJob` must be a valid job handle with
            // `JOB_OBJECT_TERMINATE` access, and `uExitCode` is an arbitrary
            // exit code for terminated processes.
            // Evidence: `job` is `Some` only after `attach_windows` stored the
            // non-null handle returned by `CreateJobObjectW`; that handle has
            // not been closed and is uniquely owned by this `ProcessTree`.
            // Casting the stored `usize` back to `HANDLE` reconstructs the same
            // opaque handle value. No Rust pointer is dereferenced.
            // Postcondition: on success every process in the job is terminated;
            // on failure the handle remains owned and is closed by `Drop`.
            let ok = unsafe { TerminateJobObject(job as HANDLE, 1) };
            if ok != 0 {
                job_terminated = true;
            } else {
                let err = std::io::Error::last_os_error();
                cleanup_error = Some(format!("TerminateJobObject failed: {}", err));
            }
        }

        if !job_terminated {
            let already_exited = matches!(child.try_wait(), Ok(Some(_)));
            if already_exited {
                cleanup_error = None;
            } else if let Some(pid) = self.pid {
                match kill_tree_taskkill(pid).await {
                    Ok(()) => {
                        cleanup_error = None;
                    }
                    Err(taskkill_err) => match child.kill().await {
                        Ok(()) => {
                            cleanup_error = Some(format!(
                                "{}; direct child was killed but descendants may remain",
                                taskkill_err
                            ));
                        }
                        Err(kill_err) => {
                            cleanup_error = Some(format!(
                                "{}; direct child kill failed: {}",
                                taskkill_err, kill_err
                            ));
                        }
                    },
                }
            } else if let Err(err) = child.kill().await {
                cleanup_error = Some(format!("failed to terminate child process: {}", err));
            }
        }

        let wait_result = wait_for_child(child).await;
        let result = combine_cleanup_result(cleanup_error, wait_result);
        if result.is_ok() {
            self.terminated = true;
        }
        result
    }

    /// Disarms the Unix process-group cleanup after a normal child exit.
    ///
    /// Windows keeps its Job Object until `Drop`; closing a job with
    /// `KILL_ON_JOB_CLOSE` is safe and also cleans up any lingering descendants.
    pub fn disarm(&mut self) {
        #[cfg(unix)]
        {
            self.pgid = None;
        }
        #[cfg(not(unix))]
        {
            let _ = self;
        }
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        #[cfg(unix)]
        {
            if let Some(pgid) = self.pgid.take() {
                // SAFETY:
                // Operation: `libc::kill(-pgid, SIGKILL)`.
                // Contract: `pid` must be a valid process or process-group ID
                // argument; a negative value addresses the process group whose
                // ID is `-pid`. The call has no Rust memory-safety
                // preconditions beyond passing a valid integer and signal.
                // Evidence: `pgid` is `Some` only from `attach`, which stored a
                // positive `i32` converted from `child.id()`; `-pgid` is
                // therefore a valid negative process-group selector and cannot
                // be `i32::MIN`. `SIGKILL` is a valid signal constant. This is
                // the only `take()` of the field, so no double close occurs.
                // Postcondition: if the future is dropped while the child is
                // still running, the child's process group receives `SIGKILL`.
                unsafe {
                    libc::kill(-pgid, libc::SIGKILL);
                }
            }
        }
        #[cfg(windows)]
        {
            if let Some(job) = self.job.take() {
                use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
                // SAFETY:
                // Operation: `CloseHandle(job as HANDLE)`.
                // Contract: `hObject` must be a valid handle owned by this
                // function and must not be closed concurrently.
                // Evidence: `job` is `Some` only after `attach_windows` stored
                // the non-null handle returned by `CreateJobObjectW`; `take()`
                // removes it from the field so this is the unique close. The
                // handle was not closed by `terminate_windows` (which only
                // calls `TerminateJobObject`). Casting the stored `usize` back
                // to `HANDLE` reconstructs the same opaque handle value.
                // Postcondition: the handle is closed; because the job has
                // `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, any remaining processes
                // in the job are terminated.
                unsafe {
                    CloseHandle(job as HANDLE);
                }
            }
        }
    }
}

fn combine_cleanup_result(
    cleanup_error: Option<String>,
    wait_result: Result<(), String>,
) -> Result<(), String> {
    match (cleanup_error, wait_result) {
        (None, Ok(())) => Ok(()),
        (Some(err), Ok(())) => Err(err),
        (None, Err(err)) => Err(err),
        (Some(cleanup), Err(wait)) => Err(format!("{}; {}", cleanup, wait)),
    }
}

async fn wait_for_child(child: &mut Child) -> Result<(), String> {
    match tokio::time::timeout(TERMINATE_WAIT, child.wait()).await {
        Ok(Ok(_)) => Ok(()),
        Ok(Err(err)) => Err(format!("failed to wait for child process: {}", err)),
        Err(_) => {
            let _ = child.kill().await;
            match tokio::time::timeout(REAP_WAIT, child.wait()).await {
                Ok(Ok(_)) => Err(
                    "timed out waiting for process tree termination; direct child was killed"
                        .to_string(),
                ),
                Ok(Err(err)) => Err(format!(
                    "timed out waiting for process tree termination and failed to reap child: {}",
                    err
                )),
                Err(_) => Err("timed out waiting for process tree termination".to_string()),
            }
        }
    }
}

#[cfg(windows)]
async fn kill_tree_taskkill(pid: u32) -> Result<(), String> {
    let pid_text = pid.to_string();
    let mut cmd = Command::new("taskkill");
    cmd.args(["/PID", pid_text.as_str(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let status = tokio::time::timeout(TERMINATE_WAIT, cmd.status())
        .await
        .map_err(|_| "taskkill timed out".to_string())?
        .map_err(|err| format!("failed to launch taskkill: {}", err))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("taskkill exited with {}", status))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};
    use std::process::Stdio;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_ID: AtomicU64 = AtomicU64::new(1);

    fn temp_pid_path() -> PathBuf {
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "astro-process-tree-{}-{}.pid",
            std::process::id(),
            id
        ))
    }

    fn direct_long_running_command() -> Command {
        #[cfg(windows)]
        {
            let mut cmd = Command::new("ping");
            cmd.args(["-n", "30", "127.0.0.1"]);
            cmd
        }
        #[cfg(not(windows))]
        {
            let mut cmd = Command::new("sleep");
            cmd.arg("30");
            cmd
        }
    }

    fn descendant_command(pid_file: &Path) -> Command {
        #[cfg(windows)]
        {
            let script = "$psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = 'ping'; $psi.Arguments = '-n 30 127.0.0.1'; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $p = [System.Diagnostics.Process]::Start($psi); Set-Content -Path $env:ASTRO_PID_FILE -Value $p.Id; Start-Sleep -Seconds 30";
            let mut cmd = Command::new("powershell");
            cmd.args(["-NoProfile", "-Command", script])
                .env("ASTRO_PID_FILE", pid_file);
            cmd
        }
        #[cfg(not(windows))]
        {
            let mut cmd = Command::new("sh");
            cmd.args(["-c", "sleep 30 & echo $! > \"$ASTRO_PID_FILE\"; wait"])
                .env("ASTRO_PID_FILE", pid_file);
            cmd
        }
    }

    fn spawn_configured(mut cmd: Command) -> Child {
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        configure_command(&mut cmd);
        cmd.spawn().expect("spawn test process")
    }

    async fn wait_for_pid_file(path: &Path) -> u32 {
        for _ in 0..600 {
            if let Ok(text) = std::fs::read_to_string(path) {
                if let Ok(pid) = text.trim().parse::<u32>() {
                    return pid;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("pid file was not written: {}", path.display());
    }

    async fn wait_until_gone(pid: u32) {
        for _ in 0..200 {
            if !process_exists(pid) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("process {} is still alive", pid);
    }

    fn process_exists(pid: u32) -> bool {
        #[cfg(windows)]
        {
            let filter = format!("PID eq {}", pid);
            let output = std::process::Command::new("tasklist")
                .args(["/FI", filter.as_str(), "/NH"])
                .output()
                .expect("tasklist");
            let text = String::from_utf8_lossy(&output.stdout);
            text.contains(&pid.to_string())
        }
        #[cfg(unix)]
        {
            // SAFETY:
            // Operation: `libc::kill(pid as i32, 0)`.
            // Contract: `pid` must be a valid process ID argument; signal 0
            // performs only existence/permission checking and has no Rust
            // memory-safety preconditions.
            // Evidence: `pid` is a positive `u32` read from a PID file written
            // by the test's own child; `i32::try_from` guards the conversion.
            // Postcondition: return value 0 or `EPERM` means the process exists;
            // `ESRCH` means it does not.
            let Ok(pid) = i32::try_from(pid) else {
                return false;
            };
            let rc = unsafe { libc::kill(pid, 0) };
            if rc == 0 {
                true
            } else {
                std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
            }
        }
        #[cfg(not(any(windows, unix)))]
        {
            let _ = pid;
            false
        }
    }

    #[tokio::test]
    async fn terminate_kills_direct_child() {
        let mut child = spawn_configured(direct_long_running_command());
        let pid = child.id().expect("child pid");
        let mut tree = ProcessTree::attach(&child);
        tree.terminate(&mut child).await.expect("terminate tree");
        wait_until_gone(pid).await;
    }

    #[tokio::test]
    async fn terminate_kills_descendants() {
        let pid_file = temp_pid_path();
        let mut child = spawn_configured(descendant_command(&pid_file));
        let parent_pid = child.id().expect("parent pid");
        let mut tree = ProcessTree::attach(&child);
        let descendant_pid = wait_for_pid_file(&pid_file).await;
        tree.terminate(&mut child).await.expect("terminate tree");
        wait_until_gone(parent_pid).await;
        wait_until_gone(descendant_pid).await;
        let _ = std::fs::remove_file(&pid_file);
    }

    #[tokio::test]
    async fn terminate_is_idempotent_and_safe_after_exit() {
        let mut child = spawn_configured(direct_long_running_command());
        let mut tree = ProcessTree::attach(&child);
        tree.terminate(&mut child).await.expect("first terminate");
        tree.terminate(&mut child)
            .await
            .expect("second terminate should be idempotent");

        #[cfg(windows)]
        let finished = {
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", "exit 0"]);
            cmd
        };
        #[cfg(not(windows))]
        let finished = {
            let mut cmd = Command::new("sh");
            cmd.args(["-c", "exit 0"]);
            cmd
        };
        let mut finished = spawn_configured(finished);
        let mut finished_tree = ProcessTree::attach(&finished);
        let _ = finished.wait().await.expect("wait for fast child");
        finished_tree
            .terminate(&mut finished)
            .await
            .expect("terminating an already-finished child must be safe");
    }

    #[tokio::test]
    async fn disarm_prevents_drop_kill_after_normal_exit() {
        let mut child = spawn_configured(direct_long_running_command());
        let pid = child.id().expect("child pid");
        let mut tree = ProcessTree::attach(&child);
        tree.disarm();
        let _ = child.kill().await;
        let _ = child.wait().await;
        drop(tree);
        wait_until_gone(pid).await;
    }

    #[test]
    fn cleanup_errors_are_propagated() {
        assert_eq!(
            combine_cleanup_result(Some("kill failed".to_string()), Ok(())),
            Err("kill failed".to_string())
        );
        assert_eq!(
            combine_cleanup_result(None, Err("wait failed".to_string())),
            Err("wait failed".to_string())
        );
        assert_eq!(
            combine_cleanup_result(
                Some("kill failed".to_string()),
                Err("wait failed".to_string())
            ),
            Err("kill failed; wait failed".to_string())
        );
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn failed_job_termination_is_reported() {
        let mut child = spawn_configured(direct_long_running_command());
        let mut tree = ProcessTree {
            job: Some(0),
            pid: None,
            terminated: false,
        };
        let result = tree.terminate(&mut child).await;
        assert!(
            result.is_err(),
            "invalid job handle must surface a cleanup error"
        );
        let _ = child.kill().await;
        let _ = child.wait().await;
    }
}
