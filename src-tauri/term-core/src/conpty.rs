//! A ConPTY session built straight on kernel32 — pipes, a pseudoconsole, and a
//! child process attached to it. No terminal crate involved; `CreatePseudoConsole`
//! is the whole trick and the rest is the documented `STARTUPINFOEX` dance that
//! every ConPTY host performs.
//!
//! The console-window suppression `util::run` needs elsewhere is deliberately
//! absent here: the child really does have a console, it is just a headless one
//! that renders into our pipe instead of onto the desktop.

use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, DuplicateHandle, DUPLICATE_SAME_ACCESS, HANDLE};
use windows::Win32::Storage::FileSystem::{ReadFile, WriteFile};
use windows::Win32::System::Console::{
    ClosePseudoConsole, CreatePseudoConsole, ResizePseudoConsole, COORD, HPCON,
};
use windows::Win32::System::Pipes::CreatePipe;
use windows::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetCurrentProcess, GetExitCodeProcess,
    GetProcessId, InitializeProcThreadAttributeList, TerminateProcess, UpdateProcThreadAttribute,
    CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, LPPROC_THREAD_ATTRIBUTE_LIST,
    PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, STARTF_USESTDHANDLES, STARTUPINFOEXW,
    STARTUPINFOW,
};

/// A raw handle we promise to move across threads ourselves. Win32 handles are
/// process-wide integers and are fine to use from any thread; the compiler has
/// no way to know that.
#[derive(Clone, Copy)]
pub struct SendHandle(pub HANDLE);
unsafe impl Send for SendHandle {}
unsafe impl Sync for SendHandle {}

pub struct ConPty {
    hpcon: HPCON,
    /// Our end of the child's stdin.
    input_write: HANDLE,
    /// Our end of the child's output, as rendered by the pseudoconsole.
    output_read: HANDLE,
    process: HANDLE,
    thread: HANDLE,
    closed: bool,
}

// Same promise as `SendHandle`: a session keeps its `ConPty` behind a mutex in
// `session.rs`, so the pseudoconsole itself is only driven from one place at a
// time. What has to stay reachable while that mutex is held by a thread stuck
// in the console - the keystroke pipe and the child process - is handed out as
// its own duplicated handle instead; see [`InputWriter`] and [`Process`].
unsafe impl Send for ConPty {}
unsafe impl Sync for ConPty {}

/// A second handle onto an object this process already has open, owned by
/// whoever asked for it and closed when they drop it. Both kinds below are
/// built on this, so that a handle used outside the `ConPty` mutex can never
/// be closed underneath its user and handed out again as something else.
fn duplicate(handle: HANDLE) -> Result<HANDLE, String> {
    unsafe {
        let me = GetCurrentProcess();
        let mut copy = HANDLE::default();
        DuplicateHandle(me, handle, me, &mut copy, 0, false, DUPLICATE_SAME_ACCESS)
            .map_err(|e| format!("DuplicateHandle failed: {e}"))?;
        Ok(copy)
    }
}

/// The keystroke end of a session's input pipe, for the writer thread alone.
///
/// A `WriteFile` into that pipe blocks for as long as the console is not
/// reading - a shell that stopped draining its input, a pump that is wedged -
/// and it used to block while holding the session's `ConPty` mutex. Everything
/// else that wanted the mutex then waited on that write: closing the tab, the
/// list of terminals, and quitting the app, which hung for good. With its own
/// handle the writer holds no lock while it waits, and tearing the
/// pseudoconsole down closes the pipe's far end, which fails the stuck write
/// and lets the writer go.
pub struct InputWriter(HANDLE);
unsafe impl Send for InputWriter {}
unsafe impl Sync for InputWriter {}

impl InputWriter {
    pub fn write(&self, data: &[u8]) -> Result<(), String> {
        unsafe {
            let mut written = 0u32;
            WriteFile(self.0, Some(data), Some(&mut written), None)
                .map_err(|e| format!("WriteFile failed: {e}"))
        }
    }
}

impl Drop for InputWriter {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

/// The VT end of a session's output pipe, for the reader thread alone.
///
/// The reader used to be handed the raw handle `ConPty` owns, and `close`
/// frees that handle while the reader may still be about to call `ReadFile`
/// on it - by which time the number can already name something else this
/// process opened since. With a handle of its own, closing the session ends
/// the reader the way it should: the console's end of the pipe goes, the read
/// sees end of file, and this handle is closed by the reader that owns it.
pub struct OutputReader(HANDLE);
unsafe impl Send for OutputReader {}
unsafe impl Sync for OutputReader {}

impl OutputReader {
    /// Blocking read of the next chunk; `None` at end of file - see
    /// [`read_chunk`].
    pub fn read(&self, buf: &mut [u8]) -> Option<usize> {
        read_chunk(SendHandle(self.0), buf)
    }
}

impl Drop for OutputReader {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

/// The child process, apart from the pseudoconsole it is attached to.
///
/// Asking whether a shell is still alive, or killing it on the way out, needs
/// nothing but the process handle - and must not queue up behind a resize or a
/// teardown that is waiting on the console's pump. This is that handle, owned
/// by the session and valid for exactly as long as the session is.
pub struct Process(HANDLE);
unsafe impl Send for Process {}
unsafe impl Sync for Process {}

impl Process {
    /// True once the child has exited.
    pub fn exited(&self) -> bool {
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let mut code = 0u32;
            match GetExitCodeProcess(self.0, &mut code) {
                Ok(()) => code != STILL_ACTIVE,
                Err(_) => true,
            }
        }
    }

    /// Kills the child. Harmless on one that has already gone.
    pub fn terminate(&self) {
        unsafe {
            let _ = TerminateProcess(self.0, 0);
        }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

/// The program a command line names, without its arguments. A whole command
/// line quoted back is not something anyone reads: what matters is which
/// program was wanted.
fn program_name(command: &str) -> String {
    let trimmed = command.trim();
    let first = match trimmed.strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or(rest),
        None => trimmed.split_whitespace().next().unwrap_or(trimmed),
    };
    Path::new(first)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| first.to_string())
}

/// Why a shell did not start, in the words of the person who asked for one.
/// The overwhelmingly common answer is that the program is not on this
/// computer, and "The system cannot find the file specified. (0x80070002)" is
/// a poor way of saying so.
fn spawn_failure(command: &str, error: &windows::core::Error) -> String {
    const NOT_FOUND: i32 = -2147024894; // HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)
    const NO_PATH: i32 = -2147024893; // HRESULT_FROM_WIN32(ERROR_PATH_NOT_FOUND)
    let program = program_name(command);
    match error.code().0 {
        NOT_FOUND | NO_PATH => format!("{program} is not installed on this computer."),
        _ => format!("{program} could not start: {}", error.message()),
    }
}

impl ConPty {
    /// Spawns `command` in `cwd`, attached to a fresh pseudoconsole.
    pub fn spawn(command: &str, cwd: &Path, cols: u16, rows: u16) -> Result<Self, String> {
        Self::spawn_with_env(command, cwd, cols, rows, &[])
    }

    /// Spawns a command with a few session-local environment overrides. The
    /// desktop process itself is deliberately left untouched: only children of
    /// this pseudoconsole see these values.
    pub fn spawn_with_env(
        command: &str,
        cwd: &Path,
        cols: u16,
        rows: u16,
        overrides: &[(&str, String)],
    ) -> Result<Self, String> {
        unsafe {
            // Two pipes: one carries our keystrokes in, the other carries the
            // pseudoconsole's rendered VT stream out.
            let mut in_read = HANDLE::default();
            let mut in_write = HANDLE::default();
            let mut out_read = HANDLE::default();
            let mut out_write = HANDLE::default();
            CreatePipe(&mut in_read, &mut in_write, None, 0)
                .map_err(|e| format!("CreatePipe (stdin) failed: {e}"))?;
            CreatePipe(&mut out_read, &mut out_write, None, 0)
                .map_err(|e| format!("CreatePipe (stdout) failed: {e}"))?;

            let size = COORD {
                X: cols.max(1) as i16,
                Y: rows.max(1) as i16,
            };
            let hpcon = CreatePseudoConsole(size, in_read, out_write, 0)
                .map_err(|e| format!("CreatePseudoConsole failed: {e}"))?;

            // The pseudoconsole duplicated both ends it was handed. Ours would
            // otherwise hold the pipes open past the child's exit and the
            // reader thread would never see EOF.
            let _ = CloseHandle(in_read);
            let _ = CloseHandle(out_write);

            // An attribute list sized for exactly one attribute. The first call
            // is expected to fail with ERROR_INSUFFICIENT_BUFFER purely to
            // report the size, so its error is discarded on purpose.
            let mut list_size: usize = 0;
            let _ = InitializeProcThreadAttributeList(None, 1, None, &mut list_size);
            let mut list_buf = vec![0u8; list_size];
            let attr_list = LPPROC_THREAD_ATTRIBUTE_LIST(list_buf.as_mut_ptr() as *mut c_void);
            InitializeProcThreadAttributeList(Some(attr_list), 1, None, &mut list_size)
                .map_err(|e| format!("InitializeProcThreadAttributeList failed: {e}"))?;

            // The handle goes in *as* the pointer value, which is what
            // PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE expects — not a pointer to it.
            UpdateProcThreadAttribute(
                attr_list,
                0,
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
                Some(hpcon.0 as *const c_void),
                std::mem::size_of::<HPCON>(),
                None,
                None,
            )
            .map_err(|e| format!("UpdateProcThreadAttribute failed: {e}"))?;

            // The std handles are pinned to null on purpose. Without
            // STARTF_USESTDHANDLES the child inherits the *parent's* stdio, and
            // a shell then writes its prompt there instead of into the
            // pseudoconsole — the console attaches correctly but nothing ever
            // reaches the pipe. Nulling them forces the child to fall back to
            // the console it is attached to, which is the pty.
            let si = STARTUPINFOEXW {
                StartupInfo: STARTUPINFOW {
                    cb: std::mem::size_of::<STARTUPINFOEXW>() as u32,
                    dwFlags: STARTF_USESTDHANDLES,
                    hStdInput: HANDLE::default(),
                    hStdOutput: HANDLE::default(),
                    hStdError: HANDLE::default(),
                    ..Default::default()
                },
                lpAttributeList: attr_list,
            };
            let mut pi = PROCESS_INFORMATION::default();
            let mut cmd = wide(command);
            let dir = wide(&cwd.to_string_lossy());
            let mut environment: Vec<(String, String)> = std::env::vars().collect();
            for (name, value) in overrides {
                environment.retain(|(key, _)| !key.eq_ignore_ascii_case(name));
                environment.push(((*name).to_string(), value.clone()));
            }
            environment.sort_by_key(|a| a.0.to_ascii_uppercase());
            let mut environment_block = Vec::<u16>::new();
            for (name, value) in environment {
                environment_block.extend(
                    std::ffi::OsStr::new(&format!("{name}={value}"))
                        .encode_wide()
                        .chain(std::iter::once(0)),
                );
            }
            environment_block.push(0);

            let spawned = CreateProcessW(
                PCWSTR::null(),
                Some(PWSTR(cmd.as_mut_ptr())),
                None,
                None,
                false,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                Some(environment_block.as_ptr() as *const c_void),
                PCWSTR(dir.as_ptr()),
                &si.StartupInfo,
                &mut pi,
            );
            DeleteProcThreadAttributeList(si.lpAttributeList);

            if let Err(e) = spawned {
                ClosePseudoConsole(hpcon);
                let _ = CloseHandle(in_write);
                let _ = CloseHandle(out_read);
                return Err(spawn_failure(command, &e));
            }

            Ok(ConPty {
                hpcon,
                input_write: in_write,
                output_read: out_read,
                process: pi.hProcess,
                thread: pi.hThread,
                closed: false,
            })
        }
    }

    /// The read end of the VT stream, for the reader thread.
    pub fn output(&self) -> SendHandle {
        SendHandle(self.output_read)
    }

    /// A keystroke handle of the writer's own - see [`InputWriter`].
    pub fn input_writer(&self) -> Result<InputWriter, String> {
        duplicate(self.input_write).map(InputWriter)
    }

    /// A VT stream handle of the reader's own - see [`OutputReader`].
    pub fn output_reader(&self) -> Result<OutputReader, String> {
        duplicate(self.output_read).map(OutputReader)
    }

    /// A handle on the child that does not need this `ConPty` - see [`Process`].
    pub fn process(&self) -> Result<Process, String> {
        duplicate(self.process).map(Process)
    }

    pub fn pid(&self) -> u32 {
        unsafe { GetProcessId(self.process) }
    }

    pub fn write(&self, data: &[u8]) -> Result<(), String> {
        unsafe {
            let mut written = 0u32;
            WriteFile(self.input_write, Some(data), Some(&mut written), None)
                .map_err(|e| format!("WriteFile failed: {e}"))
        }
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        unsafe {
            let size = COORD {
                X: cols.max(1) as i16,
                Y: rows.max(1) as i16,
            };
            ResizePseudoConsole(self.hpcon, size)
                .map_err(|e| format!("ResizePseudoConsole failed: {e}"))
        }
    }

    /// True once the child has exited, so the session can be reaped.
    pub fn exited(&self) -> bool {
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let mut code = 0u32;
            match GetExitCodeProcess(self.process, &mut code) {
                Ok(()) => code != STILL_ACTIVE,
                Err(_) => true,
            }
        }
    }

    /// Kills the child and tears the pseudoconsole down. The order matters:
    /// `ClosePseudoConsole` drops the console's copy of the output pipe, and
    /// that is what unblocks a reader thread parked in `ReadFile`.
    pub fn close(&mut self) {
        if self.closed {
            return;
        }
        self.closed = true;
        unsafe {
            let _ = TerminateProcess(self.process, 0);
            ClosePseudoConsole(self.hpcon);
            let _ = CloseHandle(self.input_write);
            let _ = CloseHandle(self.output_read);
            let _ = CloseHandle(self.process);
            let _ = CloseHandle(self.thread);
        }
    }

    /// Stops the attached shell without closing the pseudoconsole. Used during
    /// app teardown so the potentially blocking console cleanup can run later.
    pub fn terminate_child(&self) {
        unsafe {
            let _ = TerminateProcess(self.process, 0);
        }
    }
}

impl Drop for ConPty {
    fn drop(&mut self) {
        self.close();
    }
}

/// Blocking read of the next chunk of the VT stream. `None` means EOF, which is
/// how the reader thread learns the session is over.
pub fn read_chunk(handle: SendHandle, buf: &mut [u8]) -> Option<usize> {
    unsafe {
        let mut read = 0u32;
        match ReadFile(handle.0, Some(buf), Some(&mut read), None) {
            Ok(()) if read > 0 => Some(read as usize),
            _ => None,
        }
    }
}
