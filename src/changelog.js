// The release history behind the version button in the status bar.
//
// Newest first. `wintChangelog.current` is the version the status bar shows,
// and it is the version at the top of this list - the two can never drift
// apart because there is only one place to write it down.
//
// `kind` is one of "new", "better" or "fix"; it only picks the colour and the
// word in front of the line.
//
// `buildChecksum` is the SHA-256 of that version's Store exe. It is written
// after the package is built, never before: putting the hash into this file
// first would change the binary, so the number would no longer match. What's
// new hashes the running exe for the current version only on an official
// Store package (`package-msix.ps1`); older versions show the recorded number
// from when they shipped. Dev builds never hash or show a live checksum line.
window.wintChangelog = (() => {
  const releases = [
    {
      version: "0.202.1",
      title: "One WinT at a time, and close from the sidebar",
      buildChecksum: "88d8c6250556ae97255518c823d7fbda69885a8d979bb2461069b583cb8d87ed",
      date: "2026-12-11",
      changes: [
        ["fix", "WinT could run two or three times at once, each copy docking its own sidebar. After one WinT got stuck while closing, every later start, from a link, the Start menu or the Store build next to a dev build, ran as a new WinT instead of handing over to the one already running. A copy now hands over whenever a WinT answers, and takes over the hand-over itself when the one before it no longer does."],
        ["new", "Hovering a window in the sidebar shows a small X on its right. Click it to close that window."],
      ],
    },
    {
      version: "0.202.0",
      title: "The docked sidebar answers on its own",
      date: "2026-12-11",
      changes: [
        ["new", "The docked sidebar runs in a WinT process of its own. Whatever the rest of WinT is busy with, the sidebar keeps answering clicks. It closes when WinT does, and if it ever ends on its own while docked, WinT puts the taskbar back and docks it again."],
        ["better", "A click on a window in the sidebar shows straight away. A switch that takes a moment pulses on the row until it is done, and one Windows refuses is reported at the foot of the sidebar."],
        ["fix", "Switching to a window from the sidebar could leave WinT frozen for a minute or more, most often during an administrator PC Detective scan. The key press WinT sends to get past Windows' focus lock could open an invisible window menu, and WinT waited behind it until the next click."],
        ["fix", "If an invisible window menu does catch WinT, from any cause, it is now closed within half a second."],
      ],
    },
    {
      version: "0.201.1",
      title: "The wint command check always answers, and says what is wrong",
      date: "2026-12-09",
      changes: [
        ["fix", "The CLI page could stay on Checking… for good. The check no longer starts PowerShell: it reads your PATH from the registry and gives up with a message after 15 seconds."],
        ["fix", "Install could finish at once and change nothing, with no message. Every failure is now shown, and after installing WinT checks again that a new terminal would really find wint."],
        ["fix", "In the Store version, the wint command now works as a Windows app alias. Before, the copy went into a folder that only WinT can see, so terminals never found it."],
        ["new", "The CLI page lists each check it made and has a Troubleshoot as administrator button. It opens an elevated PowerShell that installs and tests wint step by step and stays open with anything that failed. Copy details puts the results on the clipboard."],
        ["better", "When the wint check fails, Settings shows the reason and a Troubleshoot link to the CLI page."],
        ["fix", "Saving your PATH keeps entries such as %USERPROFILE% as they were, instead of writing them out in full."],
      ],
    },
    {
      version: "0.201.0",
      title: "WinT no longer crashes or hangs quietly: it says what went wrong and carries on",
      date: "2026-12-09",
      changes: [
        ["new", "When something goes wrong that used to crash, freeze or blank part of WinT, a dialog says what happened, in the window you are using, and WinT carries on. It offers Continue, Reload this window, Copy details and Send report. Each fault is shown once, however often it repeats."],
        ["new", "If the WinT window stops responding for 15 seconds, Windows asks whether to restart it. No (the default) keeps waiting and asks again after a minute; the question closes itself if the window comes back. A pause of 10 seconds or more that ends by itself is reported afterwards."],
        ["new", "A window whose page stops responding for 10 seconds is reloaded and says so once it is back. If reloading does not help, or every window is stuck at once, you are asked whether to restart instead."],
        ["better", "After WinT restarts itself, following a crash, a hang you chose to end, or Windows ending it, the dialog says which, instead of a line in the status bar for a minute."],
        ["fix", "Background work that failed internally used to show an empty list as if there were nothing there. It now says the work failed."],
        ["fix", "A failure to start now shows a message and exits, instead of crashing and restarting into the same failure."],
        ["fix", "The sidebar's taskbar and docking calls to Explorer no longer run on the window's thread, so a busy or restarting Explorer cannot freeze WinT."],
        ["fix", "Updating the taskbar Jump List, pressing the Search or Clipboard shortcut while another app is hung, and Focus mode no longer freeze the window."],
        ["fix", "Quitting can no longer hang: closing terminals, the packet capture, the time tracker and the torrent engine get a few seconds each, and WinT leaves without them if they do not finish."],
        ["fix", "Terminals: closing one no longer stalls typing, resizing and pop-outs in every other terminal, and a terminal whose shell stopped reading can no longer stop WinT from quitting."],
        ["fix", "Agent questions (Claude, Codex, Gemini, Cursor, Copilot) look up the agent and the project folder in the background, so a slow drive on PATH or a project on an unreachable share no longer stalls every click in WinT. Cancelling one tab no longer waits for another tab's agent to finish."],
        ["fix", "The Assistant's tools (project checks, scans and lookups) run in the background with a time limit, and a dead network ends the answer with an error instead of waiting for ever."],
        ["fix", "Files: watching a folder on a share that went away no longer holds up other Files windows. A delete that never reports back ends after 30 seconds instead of showing Deleting for ever. Paste shows that it is reading the clipboard."],
        ["better", "Files search results are sorted and drawn once per frame, adding new results to the sorted list instead of sorting everything again, so a large search stays responsive."],
        ["better", "Tools draw once per frame however many changes arrive, and save their state only when something changed, instead of saving everything every two seconds."],
        ["better", "WinT in other languages no longer slows down on large lists: each piece of text is translated once and remembered."],
        ["better", "The Projects table updates rows in place during a scan and sorts once at the end."],
        ["fix", "A tool that never finishes opening no longer blocks switching to any other tool. After a few seconds it shows Try again."],
        ["fix", "A part of the main window that fails to draw says so, with Retry, instead of staying blank. Errors from Home, pins and search now show in the status bar when Projects is not on screen."],
        ["fix", "Pop-out tool windows show what they are doing in a status line, and a tool that fails to open says why, with Retry, instead of Starting… for ever."],
        ["better", "Workspace has a status line again. It shows what it is doing and what went wrong, and closing the window can no longer hang."],
        ["fix", "Unsaved preview changes in Workspace, and confirmations in Git, GitHub and Torrents, use WinT's own dialog instead of the Windows one that froze the window while it was open."],
        ["fix", "The first-run language choice can no longer leave its overlay up for good."],
        ["better", "Terminals' leftover-process warning opens at once and fills in, and stopping them shows which process it is on."],
        ["better", "Sidebar buttons show at once that they are working, and a slow media player can no longer pile up refreshes."],
        ["fix", "A media player or browser that stops answering can no longer freeze the sidebar's media controls or leave them waiting for good. The last known state stays on screen."],
        ["fix", "A torrent engine that stopped reading its commands could hang Restart, the watchdog and quitting. Commands to it now go through a queue that never waits."],
        ["fix", "Keep awake, the repair tools and the packet capture can no longer wait for ever: each has a time limit and says when it ran out."],
        ["fix", "Stall watch reported its own slow saves as system stalls. It now writes outside the lock its probe reads."],
        ["fix", "Saved settings, window positions, the time tracker and the clipboard history are written to a temporary file and then moved into place, so a write cut short leaves the previous copy whole. The clipboard history no longer makes the picker wait while it saves."],
        ["better", "WinT reads the time tracker, stall watch, torrent pace and keep-awake schedule in the background at start-up, instead of before the window can draw."],
        ["fix", "Closing the window waits at most half a second to save where it was, instead of on the disk."],
        ["fix", "Choosing Restart after a hang only closes WinT once the new copy has started. If it cannot start one, WinT stays open and says so."],
        ["fix", "A stuck page is reloaded when it is the only window open too, and waking the PC from sleep is no longer mistaken for a hang."],
        ["fix", "The crash dialog no longer opens behind a tool, the Workspace browser or a pop-up picker, and a failure a page has already explained is not reported a second time."],
        ["fix", "Settings, the time tracker and the tool states are saved in the order they changed, so a slow earlier save can no longer overwrite a newer one."],
        ["fix", "Keep awake no longer saves its default schedule over yours if you change it in the first moments after start-up."],
        ["fix", "A tool that finishes opening after you have moved on is closed instead of appearing over the tool you switched to, and Files no longer loses track of a long Recycle Bin move."],
      ],
    },
    {
      version: "0.200.18",
      title: "Torrent notices stay put",
      buildChecksum: "dea57fe756a4c6fe187d90409a9d9892aea15eecc7b56222a6c8839e2e9fbbbe",
      date: "2026-12-08",
      changes: [
        ["fix", "A Torrents notice cleared itself after six seconds, so a message read late was gone. Notices now sit in a footer along the bottom and stay until the next one."],
      ],
    },
    {
      version: "0.200.17",
      title: "Startup and tray, and App health, in the tool layout",
      date: "2026-12-08",
      changes: [
        ["better", "Startup and tray and App health show the rows they are still reading as placeholders by name, instead of a Reading line."],
        ["better", "Both have a footer along the bottom with the last thing they did. App health's footer follows the troubleshooting files as they are collected."],
        ["fix", "App health said nothing when Show the log file failed. The footer now shows why."],
      ],
    },
    {
      version: "0.200.16",
      title: "Screenshot says what it did",
      date: "2026-12-08",
      changes: [
        ["better", "Screenshot opens on the shortcut that puts a screenshot on the clipboard, in large type, with Take one and Take and edit beside it."],
        ["better", "The explanation cards are gone; the shortcuts are listed under To the clipboard and Take and edit, and Magnifier is one button that applies at once."],
        ["fix", "Screenshot had no status line, so a shortcut request, a failed screenshot or a magnifier setting that did not save went unreported. A footer now shows it."],
      ],
    },
    {
      version: "0.200.15",
      title: "Repair results stay in the footer",
      date: "2026-12-08",
      changes: [
        ["fix", "After a repair ran, reading its rows again replaced the result in the footer with a count. The footer now keeps the result."],
      ],
    },
    {
      version: "0.200.14",
      title: "Plain names and WinT's own dialogs throughout",
      date: "2026-12-08",
      changes: [
        ["fix", "Moving a torrent while others use the same drives, saving an edited file in a workspace preview, and continuing an old PC Detective audit no longer fall back to the browser's own box. They ask in WinT's confirmation."],
        ["better", "Loading text names what is being read: Reading git status and tech, Reading listening ports, Checking CLI registration, Starting the tool."],
        ["fix", "The Connections tool's header and Help called it Network. Path Ping, Hosts File, Disk Space and Link Router are now Path ping, Hosts file, Disk space and Link router."],
        ["better", "Help lists tools under the same sections as the rail - Home, Code, Network, Windows, Health and fixes, Everyday, Convert - instead of putting the repairs, Sound and Screenshot under More."],
      ],
    },
    {
      version: "0.200.13",
      title: "Docked sidebar opens on its state",
      date: "2026-12-08",
      changes: [
        ["better", "Docked sidebar opens on whether the sidebar is docked, on which side and how wide, in large type, with Dock and Undock beside it."],
        ["better", "The paragraphs are gone. The warning about hiding the taskbar completely is on that option, when you point at it."],
        ["better", "Tool shortcuts that are still being read show as placeholder rows by name."],
        ["fix", "Errors from the sidebar page showed in a box that was redrawn away. A footer now keeps the last thing it did."],
      ],
    },
    {
      version: "0.200.12",
      title: "GitHub shows what it is reading",
      date: "2026-12-08",
      changes: [
        ["fix", "Merging, cancelling a run, protecting a branch and unsubscribing asked in the browser's own box. They now ask in WinT's confirmation, which says what will happen."],
        ["better", "While a tab loads, the repositories or organisation being read show as placeholder rows by name, instead of a spinner and Loading."],
        ["better", "An item's details show its title, checks and reviewers as placeholder rows while they are read."],
        ["better", "A footer along the bottom says what GitHub is doing - Reading Workflow runs, Merging the pull request - or the last result or error."],
      ],
    },
    {
      version: "0.200.11",
      title: "Git asks in WinT's own dialog",
      date: "2026-12-08",
      changes: [
        ["fix", "The Git header said Version history, and Versions in simple words. It now says Git, like everywhere else in WinT."],
        ["fix", "Throwing away changes, restoring an earlier version, deleting a branch and keeping one side of a conflict asked in the browser's own box. They now ask in WinT's confirmation."],
        ["better", "While Git works, the notice says what it is doing - Pushing to the remote, Deleting branch main - instead of Working."],
        ["better", "The project list no longer repeats the tool's name in a heading of its own."],
      ],
    },
    {
      version: "0.200.10",
      title: "Event log reads as you filter",
      date: "2026-12-08",
      changes: [
        ["better", "Event log reads the newest events as soon as it opens, and again the moment a channel, level, preset or filter changes. There is no Start or Read latest to press first."],
        ["better", "Follow and Pause sit next to how many events match, in large type; the toolbar is two rows of options."],
        ["better", "The status line moved to a footer along the bottom."],
        ["fix", "A slow read no longer overwrites the result of a newer filter that finished first."],
      ],
    },
    {
      version: "0.200.9",
      title: "Keep awake on one page",
      date: "2026-12-08",
      changes: [
        ["better", "Keep awake opens on whether the PC is held awake, what for, and until when, in large type, with Keep awake and Let it sleep beside it."],
        ["better", "The seven panels are now rows of options. A click applies at once - while a hold is running, changing what it keeps awake or for how long changes the running hold."],
        ["fix", "Errors from Keep awake had nowhere to show and were lost. A footer now shows the last thing it did, with a button for Windows power settings."],
      ],
    },
    {
      version: "0.200.8",
      title: "Log tail and Lock inspector stand on their own",
      date: "2026-12-08",
      changes: [
        ["better", "PATH and environment no longer repeats Log tail and Lock inspector as tabs. Both are tools of their own."],
        ["better", "Log tail shows whether it is following and which file in large type, with Follow and Pause beside it, and a footer with the last read."],
        ["better", "The Log tail filter applies to the lines already read as you type, and a new line count is read at once while following."],
        ["better", "Lock inspector shows how many processes hold the path in large type, the processes still being asked about as a placeholder row, and a footer status line."],
      ],
    },
    {
      version: "0.200.7",
      title: "Clipboard history says what it did",
      date: "2026-12-08",
      changes: [
        ["fix", "Clipboard history had nowhere to show its messages, so errors and the prompt to click Forget unpinned again were never seen. A footer now shows the last thing it did."],
        ["better", "Forget unpinned asks once, in WinT's own confirmation, and says how many entries go."],
        ["better", "The explanation in the toolbar is gone; the footer says how many entries are kept."],
      ],
    },
    {
      version: "0.200.6",
      title: "Repairs in the new layout",
      date: "2026-12-08",
      changes: [
        ["better", "Every repair opens on how things stand now - services running, windows off-screen, connections up - in large type, with the repair's button beside it."],
        ["better", "Rows still being read show by name as placeholders instead of a Reading line."],
        ["better", "The status line sits in a footer along the bottom, with Inspect again and the related repairs, and keeps the last result after a repair redraws."],
        ["better", "Every repair asks once, in WinT's own confirmation, instead of asking for a second click on the same button."],
        ["better", "The output of the last run stays under the rows until the next one."],
      ],
    },
    {
      version: "0.200.5",
      title: "Connections keeps its new name everywhere",
      date: "2026-12-08",
      changes: [
        ["fix", "A popped-out Connections window and the assistant's tool list still used the old names Network and Ports."],
      ],
    },
    {
      version: "0.200.4",
      title: "Disk space handles folders of many small files",
      date: "2026-12-08",
      changes: [
        ["fix", "Scanning a folder of thousands of small files no longer freezes Disk space. Results reach the window in batches a few times a second instead of one message per file."],
        ["fix", "Only folders are shown as still being measured, and at most 300 of them are drawn. Every file had been drawn as a separate tile, and each result searched that whole list."],
      ],
    },
    {
      version: "0.200.3",
      title: "Long names in confirmations",
      date: "2026-12-08",
      changes: [
        ["fix", "A long file name without spaces no longer runs out of the confirmation box. It wraps inside it."],
      ],
    },
    {
      version: "0.200.2",
      title: "Disk space shows folders while they are measured",
      date: "2026-12-08",
      changes: [
        ["better", "Folders still being measured are in the treemap from the start, as shimmering tiles that grow with the size counted so far. Large folders such as Users and Windows no longer stay missing until they are done."],
        ["better", "The progress line counts against every entry in the folder from the start, and names the folders still being measured."],
        ["better", "Each area keeps its colour while the treemap rearranges."],
      ],
    },
    {
      version: "0.200.1",
      title: "Delete as administrator",
      date: "2026-12-08",
      changes: [
        ["new", "A delete that Windows refuses for lack of rights, such as files under Program Files, gets a Delete as administrator button. It asks once through the Windows prompt and removes what is left."],
        ["fix", "A refused delete said Windows would not let WinT read the file. It now says delete, and that it needs administrator rights or that a program has the file open."],
      ],
    },
    {
      version: "0.200.0",
      title: "Disk space remembers what it measured",
      date: "2026-12-08",
      changes: [
        ["new", "Measured folders are kept for 24 hours. Opening one again shows it at once, with \"Measured N ago\" in the toolbar. Refresh measures it again."],
        ["new", "A scan that was interrupted, by opening another folder or closing WinT, resumes where it stopped: only the areas it had not reached are measured."],
        ["new", "Disk space opens on the drive and folder it showed last time."],
        ["new", "The mouse back button and Backspace go one folder up. At the top of a drive, back leaves the tool as before."],
        ["better", "Leaving Disk space no longer asks whether to stop the scan. The scan keeps going, and coming back shows how far it got."],
        ["fix", "Clicks, right-clicks and the delete buttons work while a scan is running. The treemap was rebuilt on every result, so a tile could be replaced between press and release."],
        ["fix", "Up goes to the folder above the one shown, not back through the folders opened before."],
        ["fix", "Reading the list of installed applications no longer freezes WinT and the docked sidebar. On this kind of machine it takes about 15 seconds, and it ran on the thread that draws every window. It now runs in a separate process, and windows that ask at the same time share one reading."],
      ],
    },
    {
      version: "0.199.0",
      title: "Delete from Disk space",
      date: "2026-12-08",
      changes: [
        ["new", "Each area in Disk space has a delete button in its corner, shown on hover. It deletes permanently, not to the Recycle Bin, after a confirmation that names the path and the size. Right-click and the Delete key do the same."],
        ["new", "Deletes run as jobs listed under the treemap, each with a progress bar: files are counted first, then deleted, with files and bytes done out of the total. A job can be stopped; a finished one leaves the list after 8 seconds and its area leaves the treemap."],
        ["better", "Folders and files Windows needs at the top of a drive (Windows, Program Files, ProgramData, Users, the page and hibernation files and similar) have no delete button."],
      ],
    },
    {
      version: "0.198.1",
      title: "Disk space no longer freezes or crashes, and its status is always right",
      date: "2026-12-08",
      changes: [
        ["fix", "Scanning a very deeply nested folder could crash WinT: the folder walk used recursion and ran out of stack, which ends the whole app. It now keeps a list of folders to read instead, so any depth is safe."],
        ["fix", "A folder holding thousands of files froze the window while it was scanned, because every result redrew thousands of tiles and re-sorted the whole list. The treemap now draws the 300 largest areas and puts the rest in one tile that says how many there are."],
        ["fix", "If the scan failed internally it said Scanning for ever. It now always ends, with a message. While a scan is shown as running, WinT checks every two seconds that it still is, so a scan that ended unseen (in a pop-out still loading, or replaced by a scan started elsewhere) is shown as ended."],
        ["better", "The scan shows how far it has got: 142 / 310 areas measured, in the tool and in the status bar. Protected areas that were skipped are counted as the scan goes, not only at the end."],
        ["fix", "Unaccounted space is worked out from the drive's free space after the scan, not from the figure read before it."],
        ["better", "Disk Space Usage is called Disk space, and a scan handed to a pop-out window keeps its line in the status bar."],
      ],
    },
    {
      version: "0.198.0",
      title: "Tool headers, page alignment and the status bar in the new layout",
      date: "2026-12-08",
      changes: [
        ["better", "Home's list shows every pinned tool under Pinned, including those past the six that fit in the rail."],
        ["better", "Tool headers name the section and the tool, for example Everyday › Sound, in one line. The icon tile and the description line are gone from the main window; the section list already shows both."],
        ["better", "Pop out, Pin and Close are plain, smaller buttons. Pin says Pin, or Pinned with its Ctrl number."],
        ["better", "Tool pages start at the left edge instead of sitting in the middle of a wide window: Keep awake, Help, Screenshot, the Git repository picker and the Git explainer."],
        ["better", "The status bar shows what WinT is doing on the left, then Assistant, Terminal, Feedback and the version, without dividers. The AI button is now called Assistant."],
      ],
    },
    {
      version: "0.197.0",
      title: "Sections down the left edge",
      date: "2026-12-08",
      changes: [
        ["new", "A rail down the left edge holds seven sections: Home, Code, Network, Windows, Health and fixes, Everyday and Convert. Next to it, the tools in the selected section. Every tool has a section; the ten repair tools that were under More are in Health and fixes, and Sound is in Everyday."],
        ["better", "Pinned tools sit in the rail under the sections, up to six, and Settings is at the bottom of the rail. The status bar no longer carries pins or a Settings button, and the title bar no longer has a Home button."],
        ["better", "Clicking the selected section again hides the list, leaving only the rail. Below 900 px wide the list is hidden."],
        ["better", "Tools have plain names: Processes and ports, Connections, PATH and environment, Event log, Time tracker, Sound, Restart audio, Reset GPU and display, Recover off-screen windows, Reset network stack, Reset Wi-Fi, Power-cycle adapters, Re-detect USB, Clear shell cache and Clear print queue."],
      ],
    },
    {
      version: "0.196.2",
      title: "New colours, and the docked sidebar keeps to the edge",
      date: "2026-12-08",
      changes: [
        ["better", "WinT uses the new Graphite (dark) and Paper (light) colours everywhere: warm greys instead of blue-greys, and a clearer blue for the accent. Text on blue buttons in dark mode is dark, so it can be read."],
        ["fix", "Showing the taskbar again still moved the docked sidebar off the screen edge. The sidebar now puts itself back whenever it is moved from where it was docked, and also checks Windows' final answer on where it may sit, not only the first one. Both cases leave a line in the troubleshooting log."],
      ],
    },
    {
      version: "0.196.1",
      title: "The docked sidebar stays on the screen edge when the taskbar comes back",
      date: "2026-12-08",
      changes: [
        ["fix", "Showing the taskbar again could move the docked sidebar in by its own width and leave an empty strip at the screen edge. The sidebar now registers again with Windows when that happens and goes back to the edge. Each time it does, the troubleshooting log gets a line."],
      ],
    },
    {
      version: "0.196.0",
      title: "Sound in the new design: Output and Input side by side",
      date: "2026-12-08",
      changes: [
        ["new", "Sound shows Output and Input as two columns. Each has its default device with volume, mute and a live level meter, the devices to switch to, and the apps using it."],
        ["new", "Apps recording: the Input column lists the apps using a microphone, next to Apps playing under Output. Show brings an app's window to the front."],
        ["better", "The level meters move with the actual sound, so a silent output or a muted microphone is visible without playing a test. Check input is gone; the meter replaces it."],
        ["better", "Plugging in or removing an audio device updates the lists on its own."],
        ["better", "Play test sound, Restart audio and Windows settings sit in the footer of the tool."],
      ],
    },
    {
      version: "0.195.3",
      title: "Freezes that stop every window now leave evidence behind",
      date: "2026-11-27",
      changes: [
        ["better", "When every WinT window stops responding at once, the troubleshooting log now says so in one line rather than one line per window. Next to it, it records whether WinT's background work, its web engine and the Windows taskbar were still responding, and which program was in front."],
        ["new", "If every window stays stuck for 10 seconds, WinT saves memory snapshots of itself, its web engine and Explorer to %LOCALAPPDATA%\\WinT\\dumps, so the exact cause can be found afterwards. It keeps the last three sets. They hold what those programs had in memory, so they stay on this PC and are never added to the troubleshooting files."],
        ["fix", "Clipboard history no longer waits on a program that has stopped responding. That wait kept the clipboard locked for every other program until the stuck one recovered. A clipboard read that takes half a second or more now shows up in the log."],
      ],
    },
    {
      version: "0.195.2",
      title: "The Workspace keeps answering through a long agent run",
      date: "2026-11-26",
      changes: [
        ["fix", "The Workspace no longer freezes while an agent like Claude is writing into a long conversation. The chat used to redraw the whole conversation on every frame, so it got slower as the session grew, until clicks stopped getting through. It now redraws only the part that is changing."],
        ["new", "If any window's page gets stuck, or stalls for a second or more, the troubleshooting log now says which window it was, even when the window frame itself kept answering. Freezes like this one used to leave nothing in the log."],
      ],
    },
    {
      version: "0.195.1",
      title: "The wheel scrolls a window switched to from the sidebar",
      date: "2026-11-26",
      changes: [
        ["fix", "A window brought forward from the sidebar scrolls with the mouse wheel straight away. The projects view and the Workspace used to need one click inside before the wheel did anything."],
      ],
    },
    {
      version: "0.195.0",
      title: "Workspace: see what changed, paste images into chat",
      date: "2026-11-26",
      changes: [
        ["new", "Workspace: a changed file opens on its changes - the whole file with added lines in green and removed lines in red. Switch to File to edit it."],
        ["new", "Workspace: paste an image into an AI chat with Ctrl+V, or drag files and images from Explorer onto the chat, to attach them to your next message."],
        ["better", "Workspace: the Files panel opens on Changed, so the files you have touched are what you see first."],
        ["better", "Workspace: AI chat is more compact. A run of steps folds to the latest one, an edit shows only its size (+4 −2) until you open it, and long thoughts fold to two lines."],
        ["better", "Workspace: Save and Upload show their progress inside the button you pressed (Saving 3 / 12…) and the panel changes shape once, smoothly, instead of the buttons jumping up and down."],
        ["better", "Workspace: a new AI chat starts on the model you picked last time, and the model can be changed until you send the first message. Antigravity now has a model picker too."],
        ["better", "Workspace: reopening a workspace brings its chats back with their history, and no longer restores chats that were never used."],
        ["better", "Workspace: panels can be dragged to any width - no more fixed minimum or maximum."],
      ],
    },
    {
      version: "0.194.2",
      title: "Sidebar clicks bring windows to the front",
      date: "2026-11-26",
      changes: [
        ["fix", "Sidebar: clicking a window sometimes made it active but left it underneath another window. It now comes to the front every time."],
        ["fix", "Sidebar: windows running as administrator now come forward, and restore when minimized, when clicked on the rail."],
      ],
    },
    {
      version: "0.194.1",
      title: "Dragging out of Torrents no longer freezes WinT",
      date: "2026-11-24",
      changes: [
        ["fix", "Torrents: dragging files out could freeze WinT for minutes, until it had to be closed, when the program under the mouse stopped answering (a browser that will not take the drop, for one). WinT now stops waiting for that program and ends the drag within three seconds, before Windows marks it Not Responding, and says why."],
        ["fix", "Torrents: the file list no longer comes up empty after switching from a torrent with many files, scrolled down, to one with fewer."],
      ],
    },
    {
      version: "0.194.0",
      title: "Reports on favorites, and a summary on top",
      date: "2026-11-22",
      changes: [
        ["new", "Projects: an agent can now put a summary report at the top of Projects, in rich HTML with headings, lists, tables and colours. It shows what needs you first, what changed and what is fine. Fold it away, drag it taller, or hide it until the next report arrives. Claude sets it with the new set_report tool, a script with `wint cockpit report`, and an agent that only writes files with `report.html` in the cockpit folder."],
        ["new", "Projects: the report is shown safely. No script in it ever runs, it cannot reach WinT, and it loads nothing from the internet except pictures."],
        ["better", "Agents now report only on your favorite projects. Star a project to include it. The others are left out of what agents see, and any attempt to update one is refused."],
        ["fix", "Projects: the favorite star is back on the cards."],
      ],
    },
    {
      version: "0.193.3",
      title: "Simpler project cards",
      date: "2026-11-22",
      changes: [
        ["better", "Projects: cards now show only the project's name, what agents have reported about it, and the Workspace, Code and Terminal buttons. The old cards, with branch, changes, tech and the last commit, are still there under the new Details view, next to Cards and Table."],
      ],
    },
    {
      version: "0.193.2",
      title: "Claude Desktop finds WinT's tools",
      date: "2026-11-22",
      changes: [
        ["fix", "Connect Claude Desktop: Claude could show no WinT tools at all. If the `wint` command had been installed before, it stayed at that old version, which does not know `wint mcp`. WinT now updates the `wint` command when you connect and whenever Projects opens, even while Claude Desktop is using it."],
        ["fix", "Connect Claude Desktop: current versions of Claude Desktop keep their settings in a new folder (`%LOCALAPPDATA%\\Claude-Data`), so WinT was writing to the old one, which Claude no longer reads. WinT now finds the folder Claude really uses."],
      ],
    },
    {
      version: "0.193.1",
      title: "Connect Claude Desktop in one click",
      date: "2026-11-22",
      changes: [
        ["better", "Connect agents: a Connect Claude Desktop button now does the whole setup. You no longer edit a config file. WinT installs the `wint` command if it is missing and adds itself to Claude Desktop's settings, leaving the rest of them as they were and keeping a backup. It finds the settings whether Claude Desktop came from claude.ai or from the Microsoft Store, and then tells you to restart Claude and what to ask it."],
        ["new", "`wint connect claude` does the same from a terminal."],
      ],
    },
    {
      version: "0.193.0",
      title: "Projects is a status cockpit",
      date: "2026-11-22",
      changes: [
        ["new", "Projects: every project now has a status (Incident, Attention, Healthy or No report), and a line along the top says how many need you and which one to start with. Chips beside it show only the projects in one state."],
        ["new", "Projects: cards show what agents have reported about a project. That is a one-line summary, up to four KPIs, the newest notes, the next thing to do, and who reported it and when. Cards change by themselves the moment a report arrives, and the status bar says who updated which project."],
        ["new", "Projects: a project's own page has a Status section with everything reported about it. You can dismiss one note or clear the lot."],
        ["new", "Connect agents: Claude Desktop can read and update your projects over MCP with `wint mcp`. A Grok bot or any script can do the same with new `wint cockpit` commands (list, set, note, kpi, apply, clear), and an agent that can only write files can write plain JSON. The Connect agents button gives you the setup to copy and a prompt to hand the agent."],
        ["better", "Projects: a new Status sort puts the projects that need you first. It is now the default sort, and the table has a Cockpit column. Both are switched on once for existing setups, and after that whatever you choose is kept."],
        ["better", "Projects: a merge conflict or a branch behind its upstream shows as Attention even when no agent has reported."],
      ],
    },
    {
      version: "0.192.1",
      title: "Link Router's chooser no longer freezes",
      date: "2026-11-21",
      changes: [
        ["fix", "Link Router: the \"Open link with\" window could sometimes freeze and ignore every click. This happened when the app you clicked the link in was still busy. WinT tied itself to that app to come to the front, so it had to wait until that app was done. It no longer does that: the app that started the link now gives WinT permission to come to the front."],
        ["fix", "Link Router: the arrow keys, Enter, the number keys and Esc now work in the chooser as soon as it appears, with no click on it first."],
      ],
    },
    {
      version: "0.192.0",
      title: "Torrent details under the table",
      buildChecksum: "c4b13f62ec567a2a9b322781772a9da01df1e6172a582b76c72c6c121dbe160d",
      date: "2026-11-18",
      changes: [
        ["better", "Torrents: the details of the selected torrent now sit under the table instead of beside it, so the table keeps its full width and the file list gets room to breathe."],
        ["new", "Torrents: drag the splitter between the table and the details to resize them. The height is remembered; double-click the splitter to put it back."],
        ["new", "Torrents: a close button on the details pane. Clicking a torrent opens it again."],
      ],
    },
    {
      version: "0.191.1",
      title: "Sidebar no longer waits on the taskbar",
      date: "2026-11-18",
      changes: [
        ["fix", "WinT no longer freezes for several seconds when Explorer is slow to answer. The docked sidebar now checks and re-hides the taskbar in the background, so the window keeps responding while Explorer is busy."],
      ],
    },
    {
      version: "0.191.0",
      title: "Troubleshooting files",
      buildChecksum: "32892ce2a18f4b1a711b54153b442fc6648f848bf999f493f381c061d62fba87",
      date: "2026-11-18",
      changes: [
        ["new", "App health has a Collect troubleshooting files button. It packs WinT's health log, the crash reports and events Windows recorded for WinT, and a short description of the PC into one zip, then shows it selected in Explorer so it can be attached and sent."],
        ["better", "User names, the PC's name, email addresses and anything that looks like a password are removed from those files first. Memory dumps are only listed, never included."],
      ],
    },
    {
      version: "0.190.0",
      title: "WinT gets back up by itself",
      date: "2026-11-18",
      changes: [
        ["fix", "A fault in one background task no longer closes the whole app. Only that task stops, and everything else keeps running."],
        ["new", "If WinT does go down, it starts itself again. The status bar says so for a minute, and the cause is in the health log."],
        ["new", "A window whose page crashed or stopped responding reloads itself instead of staying blank. A page that keeps crashing is left alone after three tries."],
        ["new", "Restart WinT in the tray menu, for when something looks wrong but nothing has crashed."],
        ["better", "If one part of the main window fails to draw, the rest of the window still updates."],
      ],
    },
    {
      version: "0.189.3",
      title: "No more false ResizeObserver reports",
      date: "2026-11-18",
      changes: [
        ["fix", "The sidebar clock no longer reflows during a resize notification, which could raise a \"ResizeObserver loop\" error while the rail was being resized."],
        ["fix", "That harmless browser message is no longer sent as an issue report. It is kept in the health log as a note."],
      ],
    },
    {
      version: "0.189.2",
      title: "Drag files out of Torrents",
      date: "2026-11-11",
      changes: [
        ["new", "In Torrents, drag a downloaded file from a torrent's file list straight into a browser's upload box, Explorer, the desktop or any other program. Dragging one of several selected files takes them all."],
        ["better", "A file dragged out of Torrents is always copied, never moved, so the torrent keeps seeding it."],
      ],
    },
    {
      version: "0.189.1",
      title: "Save a screenshot where you choose",
      buildChecksum: "4a4cc61e0d5456336c188ea774465f877f2f8f1abfb8a0184e56324004f29a2b",
      date: "2026-11-10",
      changes: [
        ["better", "Save in the screenshot editor opens a Save As dialog, so you pick the folder and name. It starts in Pictures\\Screenshots, then remembers where you last saved one."],
        ["better", "Copy in the screenshot editor turns green and says Copied once the picture is on the clipboard."],
      ],
    },
    {
      version: "0.189.0",
      title: "Blur part of a screenshot",
      date: "2026-11-10",
      changes: [
        ["new", "The screenshot editor has a Blur tool (B): drag over anything you want hidden, then move or resize the blurred area, or change its strength with the size buttons."],
      ],
    },
    {
      version: "0.188.4",
      title: "Pinned apps start when Windows refuses",
      date: "2026-11-09",
      changes: [
        ["fix", "A sidebar pin or search result that failed with \"The request is not supported\" is now started through Windows Explorer instead of stopping at that error."],
      ],
    },
    {
      version: "0.188.3",
      title: "wt split-pane splits the terminal",
      buildChecksum: "c2e4011b7385f888a144de9294347626ed3eff50e9fe97b70a62290406abbd5a",
      date: "2026-11-06",
      changes: [
        ["fix", "A `wt split-pane` run from a terminal in the Store build now splits that terminal, instead of opening a separate Windows Terminal window."],
        ["fix", "`wt` commands return as soon as the pane has opened, instead of holding the prompt for 20 seconds and then reporting a failure. Scripts carry on to their next line, and a pane that really could not open now says why."],
        ["better", "WinT clears away the empty `wt` request folders earlier runs left behind each time it starts."],
      ],
    },
    {
      version: "0.188.2",
      title: "Files windows open in one place",
      date: "2026-11-02",
      changes: [
        ["fix", "A Files window, opened from Torrents or anywhere else, opens at the size and place Files windows were last left, instead of somewhere new each time."],
        ["better", "Opening another window of a tool while one is already up places it a step down and to the right, so it is clear there are two."],
        ["new", "Ctrl+W closes a tool window. A terminal inside a tool keeps Ctrl+W for deleting a word."],
        ["fix", "Windows no longer open a little taller each time - they come back at exactly the size they were left."],
      ],
    },
    {
      version: "0.188.1",
      title: "Double click the title bar",
      date: "2026-10-29",
      changes: [
        ["better", "Double clicking the title bar maximizes the window, and double clicking it again restores it - in the main window, every tool window, popped-out terminals, workspaces, the screenshot editor and the version history."],
      ],
    },
    {
      version: "0.188.0",
      title: "Links in terminals",
      buildChecksum: "0acf775a05245eaf0e7f42d156f75b72417edb0eceb95be1f2d9b682d99fec29",
      date: "2026-10-22",
      changes: [
        ["new", "Terminals: links that programs print as text - PowerShell's $PSStyle.FormatHyperlink, ls --hyperlink, compilers pointing at documentation - are links. They are underlined with dots, hovering shows the address they really go to, and Ctrl+click opens it. Only web addresses open, as for any other link."],
        ["fix", "Terminals: window titles with letters such as æ, ø and å, or any other non-English text, are no longer garbled."],
        ["fix", "Terminals: holding Ctrl over an address on a line with Chinese, Japanese or Korean text or emoji underlines the address itself, not the characters beside it."],
      ],
    },
    {
      version: "0.187.4",
      title: "Lighter in the background, and exact terminal editing",
      date: "2026-10-22",
      changes: [
        ["fix", "Terminals: typing or pasting over a selection replaces exactly what is selected when the line holds Chinese, Japanese or Korean text or emoji. It used to remove the wrong characters, and could cut an emoji in half."],
        ["fix", "Terminals: a command too long for one row is edited as the one line it is. Typing or pasting over a selection, Ctrl+X, Ctrl+A and clicking to move the cursor all work on any row of it, where they used to work only on the row the cursor was on."],
        ["fix", "Terminals: copying a command that wraps onto more rows copies it as one line - also after it has scrolled up - instead of breaking it where the window happened to wrap it, so pasting it back runs it whole."],
        ["fix", "Terminals: Ctrl+Delete deletes the word to the right of the cursor, the way Ctrl+Backspace deletes the one to the left. It used to delete a single character."],
        ["fix", "Terminals: selecting the command line with Shift+End or Ctrl+A, and clicking to place the cursor, stop at the end of what you typed. PowerShell's grey suggestion is no longer copied with the command, and a click on it no longer accepts it by accident."],
        ["fix", "WinT no longer grows slowly in memory for as long as it stays open in the tray."],
        ["better", "Workspaces check Git with one quick look every second, and only read everything again when something has changed. A big repository open in a workspace no longer keeps the processor busy."],
        ["better", "Tools save their state only when it has changed. A packet capture or a long PC Detective log on screen no longer makes the whole window stutter every two seconds."],
        ["better", "The window no longer waits while the GitHub sign-in is checked, while Claude Code is found to start in a terminal, while keep-awake is switched on or its hours saved, or while a Cursor answer starts."],
      ],
    },
    {
      version: "0.187.3",
      title: "Large files open at once in Notepad",
      date: "2026-10-20",
      changes: [
        ["better", "Notepad: a large text file opens at once. The start of it shows straight away and the rest is read in behind it, with how far it has got next to the file name; it can be scrolled while that happens and typed in once the whole file is there."],
        ["better", "Notepad: files up to 64 MB open, where anything over 2 MB was refused before, and typing in a large note no longer lags."],
      ],
    },
    {
      version: "0.187.2",
      title: "Print Screen works from anywhere",
      buildChecksum: "1223fc8778656402a7c2ec4d2933aedc1123b717f834bc5438bff5808b8056c7",
      date: "2026-10-16",
      changes: [
        ["fix", "Screenshot: Print Screen now takes a screenshot whatever window is in front. Windows keeps a bare Print Screen for its own screen copy and Snipping Tool, so it only reached WinT while WinT had focus; WinT now catches the key before Windows does. Print Screen with Ctrl, Shift or Alt is caught the same way."],
      ],
    },
    {
      version: "0.187.1",
      title: "Torrent ratio measured against the size",
      date: "2026-10-16",
      changes: [
        ["fix", "Torrents: the ratio is now uploaded divided by the torrent's size, on the Stats tab and in the list's Ratio column. It used to divide by what WinT itself had downloaded, so a torrent whose files were already on disk showed a ratio far above what its uploaded GB could account for."],
      ],
    },    {
      version: "0.187.0",
      title: "A magnifier for pixel-exact screenshots",
      date: "2026-10-16",
      changes: [
        ["new", "Screenshot: while you select, a magnifier follows the pointer and shows the pixels around it close up, with the exact pixel under the pointer framed and its screen position below - so the edge of a selection lands exactly where you want it. It moves aside near the edge of the screen and works on every monitor."],
        ["new", "The magnifier can be switched off on the Screenshot page, under Magnifier while selecting. The choice is kept across restarts."],
      ],
    },
    {
      version: "0.186.3",
      title: "Screenshot shortcuts stay put",
      date: "2026-10-16",
      changes: [
        ["fix", "Screenshot shortcuts and other system-wide hotkeys no longer drop out after a scan. Every finished scan used to release and re-claim every global shortcut, and at startup several of those could run over each other; now only a shortcut that actually changed is touched."],
        ["fix", "A shortcut Windows refused - Print Screen while the previous WinT was still closing, say - is asked for again every ten seconds, instead of staying dead until the next scan or a trip to Settings."],
        ["fix", "Popping Projects out into its own window no longer takes the system-wide shortcuts away from WinT, and closing it no longer leaves them doing nothing."],
      ],
    },
    {
      version: "0.186.2",
      title: "PC Detective helps you sign back in",
      date: "2026-10-15",
      changes: [
        ["better", "PC Detective: when the coding agent is signed out (\"OAuth session expired\", \"not logged in\", \"invalid API key\"), it now says so plainly and explains that asking again will fail the same way until you sign in."],
        ["new", "PC Detective: a Sign in button opens a Command Prompt with the agent's own sign-in already started and says what to do there - type /login for Claude Code; Codex, Copilot and Cursor start their login straight away. Sign in, come back and press Ask again."],
        ["better", "PC Detective: an audit running as administrator also points out that a different administrator account needs its own sign-in."],
      ],
    },
    {
      version: "0.186.1",
      title: "Terminal editing that behaves",
      date: "2026-10-14",
      changes: [
        ["fix", "Terminal: Up and Down through PowerShell history always show the whole command. The end of the previous line used to be left hanging off the new one - after a command long enough to wrap, after typing quickly before pressing Up, or when PowerShell was showing a grey suggestion."],
        ["fix", "Terminal: commands run in this terminal come back on Up exactly as they ran. A command typed quickly, or corrected with the arrow keys, used to be remembered cut short or mangled."],
        ["better", "Terminal: Up also brings back commands just run in other terminals - PowerShell's history is read again after each command instead of only when WinT started."],
        ["fix", "Terminal: going back down past the newest command restores what was typed, without PowerShell's grey suggestion added to it."],
        ["fix", "Terminal: with part of the command selected, Ctrl+V, Delete, Backspace and typing now replace the selection the way a text editor does. The selection was often lost as soon as the shell redrew the line, so the paste landed next to it and Delete did nothing."],
        ["fix", "Terminal: clicking into the command and then deleting or pasting straight away no longer removes the wrong letters."],
        ["fix", "Terminal: a triple-clicked line, or a drag that runs past the end of the command, can now be pasted over or deleted too."],
        ["better", "Terminal: double-clicking a word selects just the word, not the space after it, so pasting over it no longer runs into the next word."],
      ],
    },
    {
      version: "0.186.0",
      title: "Screenshots on a shortcut",
      date: "2026-10-13",
      changes: [
        ["new", "Screenshot: press Ctrl+Alt+S anywhere, drag over part of the screen, and that part is on the clipboard. The screen is frozen the moment the key goes down, so menus and tooltips stay in the shot. A click without dragging takes the whole screen; Esc or a right-click cancels."],
        ["new", "Ctrl+Alt+Shift+S does the same drag and opens the picture in a small editor: crop it, add arrows, circles, highlights and text, undo anything, then Copy it or Save it to Pictures\\Screenshots."],
        ["new", "Everything added in the screenshot editor stays editable: pick it with Select (V) to move it, drag its handles to resize it, or press Delete. New items come out selected, so they can be adjusted at once; arrow keys nudge, and colour and size buttons change whatever is selected."],
        ["new", "Text in the screenshot editor can be typed into again with a double-click or Enter, and has its own settings: font, size, background colour, padding around it, a border and a shadow. They change the selected text and are what the next text starts with."],
        ["new", "The screenshot editor switches between Fit, which shows the whole picture, and Full, which shows it at its real size - one picture pixel to one screen pixel - and scrolls whatever does not fit. Use the tabs at the end of the toolbar or the Tab key."],
        ["new", "Print Screen copies a screenshot too, and Ctrl+Print Screen or Shift+Print Screen opens one in the editor. Each kind of screenshot can answer to up to three shortcuts, each its own row under Settings → Hotkeys, and there is a free slot for one more copy shortcut."],
        ["new", "Pick the shortcuts right on the Screenshot tool page: click one and press the keys, or choose from suggestions like Print Screen and Ctrl+Print Screen. A key already on another screenshot moves rather than doubling up, and × removes one."],
        ["new", "When another program such as Greenshot already holds a shortcut, the Screenshot page marks it in red and says so - two programs cannot share one, and whichever claims it first keeps it. If Windows is set to open its Snipping Tool on Print Screen, the page offers the setting that turns that off."],
        ["new", "Shortcuts are always system-wide; the status bar says when a screenshot is waiting for the drag and where it went."],
      ],
    },
    {
      version: "0.185.1",
      title: "Grab windows by the top edge",
      date: "2026-10-13",
      changes: [
        ["fix", "Every WinT window can now be resized from its top edge and top corners as easily as from the sides. The grab strip along the top used to be only a few pixels tall, and the title bar right under it moved the window instead."],
      ],
    },
    {
      version: "0.185.0",
      title: "See torrents and their files go",
      buildChecksum: "3d924a6e82a6fd6214cbb0df0678236477de2dee1f3fce09649bc9faa67286d5",
      date: "2026-10-12",
      changes: [
        ["new", "Removing torrents in Torrents shows a progress bar above the list: which torrent it is on, then its files going — how many of how many, how much of the size, and the file being deleted right now."],
        ["new", "Closing or docking the Torrents window while a remove is still running asks first, and says what would be left: torrents not reached stay in the list, and files not reached stay on disk."],
        ["better", "A torrent whose files are still held open says it is waiting and trying again, instead of looking stuck."],
      ],
    },
    {
      version: "0.184.8",
      title: "Queued deletes say so",
      date: "2026-10-08",
      changes: [
        ["better", "Deleting more in Files while a delete is running now visibly queues it: those rows are struck through at once and tagged Queued, the row being deleted is tagged Deleting…, and the strip says how many more are waiting."],
      ],
    },
    {
      version: "0.184.7",
      title: "See every file go when deleting in Files",
      date: "2026-10-08",
      changes: [
        ["new", "Deleting permanently in Files counts the files first, then shows them going: how many of how many, how much of the total size, and the file being deleted right now."],
        ["new", "A Stop button on the delete strip stops a permanent delete after the file under way and says how far it got."],
        ["new", "The Delete question offers Delete permanently next to Move to Recycle Bin, and the right-click menu has both."],
        ["better", "A file that will not go no longer ends a permanent delete; the rest are deleted and the strip names what was left and why."],
      ],
    },
    {
      version: "0.184.6",
      title: "Delete and Shift+Delete always answer in Files",
      date: "2026-10-08",
      changes: [
        ["fix", "Delete and Shift+Delete in Files work on whatever is selected even when the keyboard is on the list rather than on one row. Before, the key often did nothing at all — no question, no delete."],
        ["fix", "Shift+Delete no longer stops at a read-only file inside a folder; whatever it cannot take straight away goes the way Explorer deletes it."],
        ["fix", "Drives listed under This PC can no longer be offered for deletion."],
      ],
    },
    {
      version: "0.184.5",
      title: "Deleting in Files shows how it is going",
      date: "2026-10-08",
      changes: [
        ["new", "Deleting in Files shows a strip above the list while it works: which item, how many of how many, and the seconds ticking on a big folder. What is being deleted greys out in the list and leaves it one at a time."],
        ["fix", "A delete that Windows refused used to end without a word. The strip now names every item that was not deleted and why, and stays until you close it."],
        ["better", "Deleting more while a delete is running adds to it instead of starting a second one alongside."],
      ],
    },
    {
      version: "0.184.4",
      title: "Removed torrents take their files with them",
      date: "2026-10-08",
      changes: [
        ["fix", "Removing several torrents with their files no longer leaves folders behind on the disk. Each torrent's files are deleted on their own, so one folder that is still in use cannot stop the rest."],
        ["fix", "Files the torrent engine has only just let go of are tried again for about fifteen seconds instead of one second before giving up."],
        ["better", "If any files do stay on the disk, the line under the list names them and why, and stays there instead of disappearing after six seconds."],
        ["fix", "Deleting in Files no longer says it worked when Windows only moved part of a folder to the Recycle Bin."],
      ],
    },
    {
      version: "0.184.3",
      title: "Removing many torrents at once",
      date: "2026-10-08",
      changes: [
        ["fix", "Removing or deleting several selected torrents no longer stops after the first one or two. A torrent the engine is slow to let go of gets up to a minute instead of eight seconds."],
        ["better", "Every torrent being removed says Removing… in its row straight away, and the status bar counts through them (3 / 10)."],
        ["better", "The files of a multi-remove go to the Recycle Bin in one go at the end, and one line afterwards says how many went and names any that did not."],
      ],
    },
    {
      version: "0.184.2",
      title: "Double-click the corner icon to close",
      date: "2026-10-07",
      changes: [
        ["new", "Double-clicking the WinT icon in the top-left corner closes the window the same way the close button does, with the same question about quitting or going to the tray."],
      ],
    },
    {
      version: "0.184.1",
      title: "A Folder column for search matches",
      date: "2026-10-07",
      changes: [
        ["better", "Search matches in Files get a Folder column showing where each one was found, starting from the folder you searched. A path too long for the column keeps its end and loses its start, and the column can be sorted and resized."],
      ],
    },
    {
      version: "0.184.0",
      title: "Search every folder in Files",
      date: "2026-10-07",
      changes: [
        ["new", "Files can search every folder below the one you are in: type a name in the box and press Enter, or click Search subfolders. From This PC it searches every drive."],
        ["new", "Matches fill in while the search runs, each with the folder it was found in, and the type chips, extensions, sorting and preview all work on them - one click on Folders keeps only folders."],
        ["new", "Every word you type must be in the name, and * and ? work as wildcards, so *.pdf finds every PDF. Ctrl+F jumps to the box."],
        ["better", "Back from a folder you opened out of the matches returns to the matches; Back or Esc from the matches returns to the folder you searched."],
      ],
    },
    {
      version: "0.183.3",
      title: "Torrents open in WinT Files again",
      date: "2026-10-07",
      changes: [
        ["fix", "Open in WinT Files, from a torrent's or a file's right-click menu, now opens a Files window when Torrents is in a window of its own, instead of doing nothing."],
      ],
    },
    {
      version: "0.183.2",
      title: "Deleted torrents leave the list",
      date: "2026-10-07",
      changes: [
        ["fix", "A torrent deleted while saved torrents were still being read back in no longer stays in the list as \"Waiting for the engine\", with the banner stuck on reading one more."],
        ["fix", "A torrent whose files could not all be deleted still leaves the list, instead of coming back as a greyed row."],
      ],
    },
    {
      version: "0.183.1",
      title: "A calmer Notepad",
      date: "2026-10-07",
      changes: [
        ["better", "Notepad's note list is now its own column with a clear edge, and the open note is a soft highlighted row instead of a white tab running into the page."],
        ["better", "Each note in the list shows when it was last saved and a peek at its second line, and the page shows the file name and folder it is saved in."],
        ["new", "Rename, Reveal in File Explorer and Reveal in WinT Files now sit as buttons in the top right of the open note, as well as on the right-click menu."],
        ["better", "Renaming a note opens a dialog with the name ready to edit, and it tells you straight away when a name has a character Windows will not accept."],
      ],
    },
    {
      version: "0.183.0",
      title: "WinT's terminal in VS Code",
      date: "2026-10-06",
      changes: [
        ["new", "WinT's terminal now also runs as a panel in VS Code, with Ctrl+R history search, editor-style selection, box selection and kept scrollback. It is a separate VS Code extension and works on its own: WinT does not need to be running."],
      ],
    },
    {
      version: "0.182.1",
      title: "Removed torrents stay removed",
      date: "2026-10-06",
      changes: [
        ["fix", "Removing a torrent no longer leaves it behind in the list as \"could not be loaded\". If one is already stuck like that, Remove now clears it."],
        ["better", "The right-click menu on a torrent now says Move to Recycle Bin and Delete now, instead of the wordier \"Remove, files to Recycle Bin\" and \"Remove, delete the files for good\"."],
      ],
    },
    {
      version: "0.182.0",
      title: "Read text files in the Files preview",
      date: "2026-10-06",
      changes: [
        ["new", "The preview panel in Files now shows what is in text files - .txt, .md, logs, CSV, code, config files, README and dotfiles like .gitignore - including files inside a zip. Very large files show their start, and a file that only looks like text says so instead of showing garbage."],
      ],
    },
    {
      version: "0.181.2",
      title: "Find a note's file",
      date: "2026-10-06",
      changes: [
        ["new", "Right-clicking a note in Notepad opens a menu: Rename, Reveal in File Explorer, which opens the note's folder with the file selected, and Reveal in WinT Files, which opens its folder in a new Files window."],
      ],
    },
    {
      version: "0.181.1",
      title: "No more black windows",
      date: "2026-10-06",
      changes: [
        ["fix", "A window that comes up without its parts - which can happen just after the PC wakes from sleep - no longer stays black with no way to move or close it. It says it could not load, counts down, and loads itself again. Retry now does it straight away."],
        ["fix", "The terminal panel opens again, and the default shell and Ctrl+R history settings work again. A file they need had gone missing from the app."],
      ],
    },
    {
      version: "0.181.0",
      title: "Torrents sort by more than one column",
      date: "2026-10-05",
      changes: [
        ["new", "The torrent list can be sorted by several columns at once. Each heading you click becomes the main sort, and the ones you clicked before it break ties. Click Down and then Completed, and finished torrents are listed by date while the ones still downloading stay ordered by speed. Small numbers on the headings show the order."],
        ["fix", "A saved torrent the engine cannot load no longer shows \"Waiting for the engine\" forever. It now says \"Could not be loaded\", and hovering the status shows why."],
        ["fix", "Removing a torrent that could not be loaded no longer fails with \"torrent not found\". A banner over the list also removes all of them in one click. Their files are left where they are."],
      ],
    },
    {
      version: "0.180.3",
      title: "The torrent engine always shuts down",
      date: "2026-10-05",
      changes: [
        ["fix", "The torrent engine no longer keeps running after WinT closes when a drive has stopped answering. It used to wait on that drive forever, so it held its files open and could not be stopped even from an admin prompt. Now it gives the drive 10 seconds and then leaves."],
        ["fix", "When a move gives up on a file because the old drive stopped answering, it now cancels the stuck read instead of leaving it waiting. A read left waiting is what kept the engine from shutting down."],
      ],
    },
    {
      version: "0.180.2",
      title: "Moves off a failing drive finish",
      date: "2026-10-05",
      changes: [
        ["fix", "Moving a torrent off a drive that has stopped answering no longer sticks on \"Removing the originals\". The originals are now removed in the background with a count you can watch, and if the old drive goes quiet for 30 seconds the move finishes anyway. The torrent is already running from its new folder by then, and the panel says how many originals were left on the old drive."],
        ["fix", "A drive that stops answering no longer freezes the Torrents list. The check for missing files used to hold up every update after it, so the list showed the \"no updates have arrived\" warning even though the engine was fine."],
      ],
    },
    {
      version: "0.180.1",
      title: "Sidebar settings stay put",
      date: "2026-10-02",
      changes: [
        ["fix", "The docked sidebar no longer forgets its settings when it reloads. With music or a video playing, the rail saved the track it saw before it had read your settings back, and that save put every switch, size and pinned tool back to its default."],
      ],
    },
    {
      version: "0.180.0",
      title: "Notepad",
      date: "2026-10-02",
      changes: [
        ["new", "A Notepad tool: plain text, nothing else, with every note as a tab down the left side. Press New and start typing - the note saves itself a moment after you stop, and the tab is named after its first line."],
        ["new", "Notes are ordinary .txt files, one per note, in a folder you choose under the settings button. It starts as WinT Notes in your Documents folder, and any .txt you drop in that folder shows up as a tab."],
        ["new", "The open button opens a text file from anywhere. It stays where it is and saves back to its own place, and closing its tab never deletes it. Ctrl+N makes a new note and Ctrl+O opens a file."],
        ["new", "Hover a tab for its × to delete the note - WinT asks first, and the file goes to the Recycle Bin. On a file opened from elsewhere the × only closes the tab. Right-click a tab to rename its file."],
        ["new", "Notepad settings have a text formatting section: font family, style and size with a live preview, and a word wrap switch. They apply to every note."],
        ["fix", "A tool in a window of its own - popped out, or opened from the sidebar - can ask before doing something again. The question was never shown there, so actions that need a yes, like removing a torrent, quietly did nothing."],
        ["better", "Find a tool… in the Docked Sidebar settings now searches every tool, not just the tab you are on, and finds tools by what they do as well as by name - \"text\" finds Notepad, \"freeze\" finds Input Stall Watch. Each word counts on its own, and tools whose name matches come first."],
      ],
    },
    {
      version: "0.179.1",
      title: "WinT comes back full size",
      date: "2026-10-02",
      changes: [
        ["fix", "Bringing WinT back from the taskbar, the tray, the sidebar or a second start no longer opens it as a tiny window. It returns at the size and place you left it, and a window that has somehow ended up smaller than WinT's minimum opens at the normal 1400 × 900 instead."],
      ],
    },
    {
      version: "0.179.0",
      title: "A volume row on the sidebar",
      buildChecksum: "d5c105e3e40c280fcf00f2969430d3a1537985049c3a548938617855c17a6c55",
      date: "2026-10-02",
      changes: [
        ["new", "The sidebar has a volume row of its own across the full width of the rail. It has a real slider, a mute button that works with one click, the level in numbers, and a speaker button that opens the Sound Device Switcher in its own window. The wheel works anywhere along the row, and right-clicking it opens the same menu as the tray icon."],
        ["better", "The row and the small tray icon are separate switches in the Docked Sidebar settings, so you can keep either one or both. The row is on by default. Until the first reading arrives, its slider shimmers in place instead of showing a level that was never read."],
        ["better", "The Sound Device Switcher has one mute control per device instead of two. The speaker or microphone icon beside each slider is the switch: click it to mute or unmute, and it turns amber while the device is silenced."],
        ["better", "The Sound Device Switcher no longer lists Console, Multimedia and Communications under each heading. Those are the three roles Windows tracks separately, but the switcher always sets all three together, so the label had nothing to tell you. Each device now just says Default or Set as default."],
        ["better", "A muted microphone no longer carries a permanent warning, and its Check input button is no longer greyed out. Click it, and the switcher says the microphone is muted and offers to unmute it and run the check in one go. The result is a plain line under the microphone rather than a grey box."],
        ["better", "The Sound Device Switcher puts input on the left and output on the right, headed Input / Recording and Output / Playback, so the columns read the same whichever word you know them by."],
        ["fix", "Clicking the app name on the sidebar player now brings up the browser profile that is actually playing, even when the music is in a background tab. Edge and Chrome often report only their own name for the music, which every profile shares, so the sidebar used to settle for whichever window was in front — usually the default profile. It now looks for the track among the names of every tab in each window."],
        ["fix", "The sidebar no longer draws a double line above the tool shortcuts. The window list and the section under it each drew their own line, a few pixels apart."],
        ["fix", "Changing the volume while muted now unmutes the device, the way the Windows slider does. Before, the sidebar showed the sound as on while Windows kept it muted."],
      ],
    },
    {
      version: "0.178.4",
      title: "The torrent engine shuts itself down when WinT goes",
      date: "2026-10-01",
      changes: [
        ["fix", "The torrent engine now watches WinT's process directly instead of trusting its pipe. It was meant to stop the moment WinT closed its end of the pipe — but Windows hands a copy of that pipe to every other program WinT starts while the engine is up, and any one of them keeps it open after WinT has gone. The end never arrived, the engine ran on with nothing to serve, and it held its own program file open so the next build could not replace it. It now also waits on WinT itself, which no other process can hold open on its behalf."],
        ["better", "An engine that outlives WinT now shuts down properly rather than being killed. Waiting on the process means it finds out in time to write down what it has transferred and close the session, instead of being stopped mid-write by the containment that catches it afterwards."],
      ],
    },
    {
      version: "0.178.3",
      title: "A move clears the drives for itself",
      date: "2026-10-01",
      changes: [
        ["new", "A move now stands the other torrents on those drives down itself, instead of going ahead at a tenth of the speed. Before it starts, WinT looks at what else is using the drive it is reading from and the one it is writing to, names them, and asks — once. Say yes and they are paused for the length of the move and started again when it finishes, however it finishes. Torrents you had paused yourself are left alone and stay paused: only the ones the move stopped are started again."],
        ["better", "The reason is given rather than assumed: anything else reading or writing the same drive makes a move many times slower, and on a drive that is already struggling it makes the move give up on files it would otherwise have taken, because they are merely queued behind someone else's read."],
        ["better", "The move panel says how many torrents it paused for the move, for as long as they are paused. A torrent that has stopped and cannot be accounted for is worse than a slow one."],
        ["fix", "A move that is interrupted no longer leaves those torrents paused. What it stood down is written to disk before anything is paused, so the next start lets them run again — and it does that before it does anything else, because torrents left paused by a move that died look exactly like torrents somebody meant to pause."],
      ],
    },
    {
      version: "0.178.2",
      title: "A torrent being moved stays in the list",
      date: "2026-10-01",
      changes: [
        ["fix", "Moving a torrent no longer takes it out of the list while it happens. The engine had to let go of the torrent before its files could be touched, so for the whole length of a move — hours, on a drive that is struggling — the torrent was simply not there, and if the move stalled or the engine restarted it stayed not there. A move to another drive now copies the files while the torrent is still in the list, paused and visible: copying only needs to read them, which works perfectly well with the engine still holding them open. The torrent leaves the list for the one moment it takes to point it at its new home, and is back by the end of it."],
        ["fix", "Nothing is deleted until the torrent is back in the list and has accepted the copies. A move that goes wrong now costs a stray copy rather than any data — and only files whose copy completed are removed, so anything that could not be read is still exactly where it was. Empty folders left behind go; anything still holding a file stays."],
        ["new", "A move within one drive — which must take the files exclusively, so the torrent does have to leave the list for a few seconds — now writes down what it is doing first, with its own copy of the torrent file. If WinT or the engine stops in that moment, the next start reads the note and puts the torrent back at the address it was being moved to rather than leaving it lost."],
        ["better", "The move panel names the step it is on: copying, renaming, adding it back, removing the originals. They are not interchangeable and they do not take remotely similar amounts of time."],
      ],
    },
    {
      version: "0.178.1",
      title: "A move no longer stops on the first unreadable file",
      date: "2026-10-01",
      changes: [
        ["fix", "A move now gives up on a file the drive will not read, instead of waiting for it. A read from a failing disk does not fail — Windows retries it inside the driver, for minutes per sector — so one bad file held the whole move for as long as the drive felt like, and a move of hundreds of files got through one. Each file is now watched while it copies: while bytes keep arriving it is left alone, and when they stop for thirty seconds the file is written off, named in the panel, and downloaded again like any other it could not take."],
        ["fix", "Reading the list of drives no longer stalls on a drive that has stopped answering. The check added in 0.177.4 asked each drive a cheap question and then went on to make the expensive call anyway — a failing disk answers the first instantly from a cache and leaves the second sitting in the driver for minutes, so the stalls it was meant to prevent carried on happening, fourteen times in one run. The size and the free space now come from that one blocking call itself, made on a thread WinT is willing to abandon."],
        ["new", "The folder to move a torrent to can now be typed, with browsing as the option rather than the only way. Windows' own folder picker reads the shell's view of the PC, which asks every drive about itself — so on a PC with a drive that has stopped answering, the picker is the one control that cannot be relied on to open, which is exactly when moving a torrent off that drive is most wanted."],
      ],
    },
    {
      version: "0.178.0",
      title: "Move a torrent to another drive",
      date: "2026-10-01",
      changes: [
        ["new", "A torrent can now be moved. Pick a folder and WinT takes the torrent's files there, points the torrent at its new home and carries on seeding — no removing and re-adding, and nothing is downloaded again that does not have to be. The torrent keeps its place in the queue, its file selection and whether it was paused."],
        ["new", "Whatever cannot be moved is simply fetched again. Each file is taken across on its own, and one that will not come — because the drive it is on will not give the data back — is left where it is and recorded. The torrent is hash-checked at its new address on the way in, so every piece that did not arrive is marked as needed and downloaded again. Moving a torrent off a drive that is failing therefore rescues everything still readable and re-fetches only the rest, and the panel lists by name what it could not take."],
        ["better", "A move to another drive copies, which means it reads every byte — and that is what finds the damage. A move within one drive is a rename, which never reads the data, so it is instant and keeps whatever was already unreadable. The panel says which of the two is happening and how far along it is, file by file, with a running byte count rather than a spinner."],
        ["better", "A move can be stopped, and stopping it is not destructive: what has already crossed stays at the new address, the torrent is put back together there, and the rest is downloaded again. Closing the Torrents page does not stop a move, and reopening it finds the move still running — or the summary of how the last one went."],
      ],
    },
    {
      version: "0.177.4",
      title: "One dead drive stops taking the rest of WinT with it",
      date: "2026-10-01",
      changes: [
        ["fix", "A drive that has stopped answering no longer piles up stuck work in the background. Windows does not fail a call to a drive whose controller has gone away — it simply never answers, for minutes at a time — and the drive list is re-read every half minute by anything showing free space, so one unresponsive drive left a blocked thread behind on every refresh, for as long as WinT ran. Each drive is now asked one small question with a three-second deadline before Windows is asked anything that can block, and that answer is shared across the whole app. A drive that cannot answer is left out of the list until it can."],
        ["better", "Disk Check still lists a drive that is not answering, because that is the drive you came to check. It appears without its label or its size, rather than holding the whole page up waiting for a drive that will not say."],
        ["better", "A freeze now names the function it froze in. The log had been recording the stack as a module and an offset — `wint+0x1d464b4` — which nothing on the machine could turn back into anything readable, so the one thing written down to explain a freeze explained nothing. It now resolves the function, with the file and line where those are available."],
      ],
    },
    {
      version: "0.177.3",
      title: "Pause says so the moment you click it",
      date: "2026-10-01",
      changes: [
        ["better", "Pause and Resume now say what they are doing straight away. The row says “Pausing…”, the button says it too and takes no second click, and the status line names the torrent — until the engine confirms it. Everything on that page had waited for the next snapshot, which is right for a number and wrong for a button: a torrent being hash-checked only stops at the next piece, so for a second or more a pause looked like nothing at all had happened."],
        ["fix", "Pausing a torrent while its files were being checked can no longer be left waiting. The torrent engine's helper kept its one lock held while it asked the disk whether finished torrents' files were still there, and while it moved torrents in and out of the download queue — both of which touch the disk, and both of which take as long as a faulted drive takes to answer. A pause you clicked queued up behind that. The sweeps now take the lock only long enough to read what they need and let go of it before touching the disk."],
        ["fix", "A torrent paused mid-check is no longer told to pause again every two seconds, each time writing its resume data back to the disk it had just been taken off."],
      ],
    },
    {
      version: "0.177.2",
      title: "A drag can no longer take the window down with it",
      date: "2026-10-01",
      changes: [
        ["fix", "Dragging files out of Files while the drive they live on had stopped answering froze the whole window. A drag has to run on the thread that draws the window — that is the only thread Windows will start one from — and it lasts until whatever you drop onto is finished with it, so a drop target waiting on a drive that never answers held the window with it until Windows called WinT hung. Everything a drag needs is now built before the window's thread is handed anything: the files are turned into shell items off the window's thread, and the drive is asked a simple question first. A drive that cannot answer it within three seconds gets a line saying so, instead of a frozen window."],
        ["better", "The watchdog now ends a drag it finds holding a stuck window, rather than only writing it down. It had been recording the same freeze every five seconds with nothing it could do about it; it now asks Windows to stop the drag, which lands the moment the call it is stuck in returns — so the window comes back at the first opportunity instead of being handed into the rest of the drag."],
        ["fix", "A torrent writing to a drive that had faulted could stop writing for good. The limit WinT puts on a struggling drive was read in one place and changed in another, so a write waiting its turn could miss the moment the drive was declared healthy again and then wait forever. The limit and the queue it applies to are now one thing. A write that succeeds on a retry also counts towards the drive being considered steady again — before, only writes that never faulted at all did, so a drive that was recovering stayed clamped longer than it had earned."],
      ],
    },
    {
      version: "0.177.1",
      title: "The Store build can tell when it is the browser you chose",
      buildChecksum: "113d67e53df94ee354d9c104b706b62bb6f42eb87f48fa8eec2e6a72d0d5e936",
      date: "2026-10-01",
      changes: [
        ["fix", "Once you pick the Store build of WinT for links, WinT now knows it. Windows files a packaged app's link handler under a generated name of its own rather than the one WinT writes, so WinT was comparing the two, finding them different and concluding it had not been chosen — Link Router showed the last two lines of the checklist red, and the question about becoming your default browser came back every time WinT started, however many times you had already answered it. WinT now asks Windows which app the name it recorded actually stands for."],
        ["fix", "The Store build is asked the default-browser question at all. It was skipped unless WinT had written its registration into the registry — something a packaged build cannot do in a place anything else can read — so the one build that needs the Windows picker was the one never pointed at it."],
      ],
    },
    {
      version: "0.177.0",
      title: "Checking the sectors, and going easy on a drive that is struggling",
      date: "2026-09-30",
      changes: [
        ["new", "Disk Check can now run Windows' /R pass: it fixes what it finds and then reads every sector on the drive, moving what it can out of any it cannot read and recording them so the file system never uses them again. That is the one thing that fences off failing media, and it is priced accordingly — it locks the volume, so nothing else may be using the drive, and it runs for hours on a large one."],
        ["better", "A repair pass will never answer chkdsk's questions on your behalf. A drive with files open stays mounted and the check reports that it could not lock it, rather than forcing a dismount and pulling the volume out from under whatever was using it. On the drive Windows is running from, where a repair can only ever mean a check at the next restart, it declines and says so — a tool should not be able to hold a machine out of Windows for hours without being asked."],
        ["new", "A drive that faults on a write is now written to one piece at a time until it settles. A torrent asks a disk for close to the hardest thing it can be asked — many small writes at scattered offsets across thousands of files at once — and an external drive whose controller is struggling struggles most under exactly that. When one answers with a device fault, everything WinT writes to that drive queues behind a single writer until it has gone a minute without faulting, then opens up again. Healthy drives never notice: they are not queued at all."],
      ],
    },
    {
      version: "0.176.1",
      title: "The disk scan asks for administrator itself",
      date: "2026-09-30",
      changes: [
        ["better", "Disk Check's online scan no longer asks you to restart WinT as administrator. It asks Windows for the rights it needs for that one run, the way the hosts file and PC Detective do: one prompt, while WinT keeps running, and the scan starts the moment you approve it."],
        ["better", "An elevated scan reports its progress exactly as an ordinary check does — stage, percentage, elapsed time. While the prompt is still on screen the panel says it is waiting for it, rather than showing a bar that cannot move yet."],
        ["fix", "Stopping a check now reports what actually happened. Windows does not let WinT stop a scan it granted administrator rights to, and the panel says that instead of claiming it stopped."],
      ],
    },
    {
      version: "0.176.0",
      title: "Disk Check",
      date: "2026-09-30",
      changes: [
        ["new", "Disk Check runs Windows' own chkdsk on any local drive and shows what it is doing while it does it. chkdsk reports itself through one console line it keeps rewriting, so from a terminal it looks stuck for minutes; here it becomes the stage it has reached, the percentage through that stage, how far the whole run is, and how long it has been going."],
        ["new", "Pick the drive from a list of the volumes on this machine, with the label, the file system and how full each one is, then choose a read-only check - which writes nothing and needs no administrator - or the online /scan pass. The scan is offered only when WinT is running as administrator, and it never dismounts a volume or schedules a check at the next boot."],
        ["new", "What chkdsk found is read back as a report - file records, indexes, security descriptors, the space it accounts for and the verdict in words - with the raw console output one click away if you want it. A check can be stopped at any point, and it keeps running if you move to another tool."],
      ],
    },
    {
      version: "0.175.0",
      title: "Files opens the instant you click it",
      date: "2026-09-30",
      changes: [
        ["better", "Files opens instantly. Opening a tool for the first time built a browser environment for it from nothing — its own process, an empty cache, then the whole page read from scratch — and every second of that sat between the click and anything appearing. WinT now builds the tool you had open last while you are still looking at the overview, so clicking it only has to show it."],
        ["better", "Files no longer waits for its own contents before it appears. It used to hold its loading screen until the drive list, the saved layout and a full folder listing had all come back from Windows — three separate round trips, the slowest of them a folder that can take a second to read. The window is there straight away now, with named skeletons wherever something is still on its way."],
        ["better", "Every window starts faster. Each one — the main window and each tool, all with caches of their own — read and compiled the entire English text catalogue on startup, a third of a megabyte of it, and then watched every element it would ever draw in case it needed translating. In English none of that changed a single word, so none of it happens any more. Choosing another language loads it then."],
        ["fix", "A file list made taller by resizing the window now fills the space it gained, instead of stopping where the old bottom used to be."],
      ],
    },
    {
      version: "0.174.1",
      title: "Tools speak the language you chose",
      date: "2026-09-30",
      changes: [
        ["fix", "Tools stayed in English — or in the Windows language — however the app's language was set. A tool runs in a webview of its own with its own storage, so the language the shell had written down was simply not there to read, and every tool fell back on asking Windows. The chosen language is now saved where a tool can reach it and travels with the tool as it opens, so a tool is in the right language from its first frame."],
        ["better", "Changing the language now reaches the tools that are already open, instead of only the ones opened afterwards."],
        ["fix", "The app could stop responding while files were being dragged out of Files, long enough for Windows to offer to close it. Previews are read from the Windows shell, and each window was asking for four at a time on its own — so a second Files window, a preview pane and Disk Space together could have ten requests inside the shell at once. When the shell went slow they all sat there waiting together, and a drag, which asks the shell for the files it is carrying, had to queue behind them. Four at a time is now the limit across the whole app."],
      ],
    },
    {
      version: "0.174.0",
      title: "Downloaded files stop claiming to be empty",
      date: "2026-09-30",
      changes: [
        ["fix", "A finished torrent could leave most of its files reading 0 B in Files, in Explorer and everywhere else that lists a folder, even though the download was complete and the files were whole. Windows only writes a file's size into the folder listing when the last handle on it closes, and the engine holds every file of a running torrent open — so the listing stayed at the size the file was created with. The sizes are now brought up to date the moment a torrent finishes, and once a minute while one is still running, so a folder fills up on screen the way it fills up on disk."],
        ["fix", "Transferred totals grew by the size of the library every time the engine restarted, so a torrent fetched once could claim hundreds of gigabytes downloaded. The reading each total is measured against was being thrown away on shutdown; it is now kept, and a torrent whose reading has never been taken is written down rather than counted."],
        ["fix", "An external drive that faults on a single write — \"I/O device error\" — no longer takes the torrent down with it. Under a torrent's load a USB disk can stall long enough to be reset, and the same write succeeds moments later, so the engine now waits it out across a few tries before giving up. A drive that really has gone still says so within seconds."],
        ["new", "A torrent that has stopped with an error now has a Try again button, in its error box and on its right-click menu. Nothing restarts a failed torrent by itself — whatever stopped it is usually still true a second later — but a drive that faulted has often come back by the time the error has been read, and until now the only way to ask was to remove the torrent and add it again. Trying again checks what is already on disk and carries on from there, so nothing is downloaded twice."],
        ["better", "Tool windows open straight away. Every one of them used to parse the code for all twelve tools before it could show anything — half a megabyte of other tools' work between the click and the first pixel. A window now loads only the tool it is actually opening, and does it after it is already on screen."],
      ],
    },
    {
      version: "0.173.4",
      title: "A write the disk will not take one way is tried the other",
      date: "2026-09-30",
      changes: [
        ["better", "Writes normally carry their position with them, so several peers can fill different parts of one file at the same time. Some drives refuse that on a part-downloaded file — answering “Incorrect function” to a write that is perfectly ordinary — and one such file could stop a whole torrent. The engine now seeks to the spot and writes there instead, which those drives accept. It does this only after the normal way has been refused, and one writer at a time, so nothing can land in the wrong place."],
        ["fix", "That same refusal was being read as the drive having been unplugged, which sent the engine off to reopen the file — half a minute of waiting that could never have helped. It is no longer mistaken for one."],
      ],
    },
    {
      version: "0.173.3",
      title: "The Engine tab opens on the first click",
      date: "2026-09-30",
      changes: [
        ["fix", "Opening the Engine tab in Torrents for the first time left the window on the previous tab for a moment while the engine log — thousands of lines — was laid out. The tab and its panels now appear at once and the log arrives straight after, with “Reading the engine log…” in its place until it does."],
      ],
    },
    {
      version: "0.173.2",
      title: "A write that fails says which file and where",
      date: "2026-09-29",
      changes: [
        ["better", "A failed write now reports the file it was writing, how far into it, how big the write was, how big the file already is and what Windows says about it — in the error itself, where it can be read and copied, not only in the log. One awkward file and a drive in trouble produced the same bare message before, and they call for opposite responses."],
        ["fix", "A write that failed said it had been tried three times even when it had been tried once. A second attempt is only made for errors that can pass on their own, and the message now says how many attempts were really made — which is the whole point of mentioning them."],
        ["better", "If a file cannot be marked sparse — which is how a part-downloaded file avoids taking its full size on disk, and which exFAT and FAT32 cannot do — the engine now says so instead of passing over it silently."],
      ],
    },
    {
      version: "0.173.1",
      title: "A drive that comes back is picked up again",
      date: "2026-09-29",
      changes: [
        ["better", "A removable drive that disappears while torrents are using it no longer ends them. Every file open on it is dead once it goes, and Windows answers those with “Incorrect function” forever — retrying could never work, because the handle itself is what broke. The file is now opened again and the read or write tried once more, so a drive that drops and comes back is picked up where it left off instead of needing the engine restarted."],
      ],
    },
    {
      version: "0.173.0",
      title: "Errors you can actually read, and a disk hiccup you can survive",
      date: "2026-09-29",
      changes: [
        ["new", "A torrent that has failed now shows the whole error in its details pane, in text you can select, with a Copy button. It used to be a hover tooltip, which is the one place text cannot be selected, cannot be copied, and vanishes before you can screenshot it — which is exactly what you want to do with an error you mean to report."],
        ["new", "Disk failures are named in plain language instead of a number. “os error 1117” now reads as the drive reporting a hardware fault, and “os error 1” as the drive having stopped answering altogether — told apart from a full disk, a filename Windows will not take, and a file another program is holding open, because only one of those is something WinT can do anything about."],
        ["better", "A failed write to disk is tried again a couple of times before the torrent is given up on. A removable drive that drops for a moment, or a device still spinning up, reports a hard error and then works on the next attempt; that used to throw the torrent away over a hiccup. A drive that is genuinely failing answers the same way every time and still stops, now saying so after three attempts."],
        ["new", "The diagnostics say how many peers are actually connected, across every torrent. A list of torrents all saying “Seeding” looks the same whether the swarm has found this PC or not, and nothing can be uploaded until it has — so when the number is zero and there is something to share, it says so rather than leaving it to be inferred."],
        ["fix", "The Engine tab opens straight away. It was waiting for the whole log to be laid out before the tab appeared, so a long-running engine made it look like the click had not registered. The panels come up immediately and the log fills in a frame later; only the newest lines are drawn, while Copy still hands over all of them."],
      ],
    },
    {
      version: "0.172.4",
      title: "A wedged file check now says so",
      date: "2026-09-29",
      changes: [
        ["better", "When checking a torrent's files stops dead — a read that never comes back, which is what a disk that has stopped answering looks like — the check could not report it, because the thread that would do the reporting is the one that is stuck. A watcher outside it now notices the percentage has not moved for a minute and names the file it is blocked on, in the Torrents diagnostics."],
      ],
    },
    {
      version: "0.172.3",
      title: "The file check says what it is doing",
      date: "2026-09-29",
      changes: [
        ["better", "A torrent stuck partway through checking its files used to be a percentage that simply stopped moving, with nothing to say whether it was slow or wedged. The engine now reports how far the hash pass has got every ten seconds, and names any file it could not read — those count as missing, which is what makes a torrent with a complete-looking folder check as 0%. It shows up in the Torrents diagnostics."],
      ],
    },
    {
      version: "0.172.2",
      title: "Torrents survive a taken port and an awkward filename",
      date: "2026-09-29",
      changes: [
        ["fix", "If anything else held the port the torrent engine wanted for peer discovery, the engine refused to start at all and the supervisor restarted it every few seconds forever — the port was still taken each time, so no torrent ever ran. The usual culprit is an engine left behind by an earlier run. The port is now a preference rather than a requirement: one that cannot be had is swapped for a free one, the engine comes up, and the port it settles on is the one it asks for next time."],
        ["fix", "A torrent containing a file whose name Windows will not accept — anything with ? : \" < > | or * in it, which is ordinary on the machines many torrents are made on — failed with a write error and stopped, over one character in one file. Those characters are now replaced with an underscore in the name on disk. What the torrent shares with everyone else is unchanged."],
        ["better", "Updated the window and tray toolkit to its current release."],
      ],
    },
    {
      version: "0.172.1",
      title: "Torrents check one disk at a time, not one torrent at a time",
      date: "2026-09-29",
      changes: [
        ["fix", "A long queue of torrents waiting to be checked stopped everything from seeding. Only one torrent in the whole app was ever hash-checked at a time, so a big torrent on one disk held back every torrent on every other disk, and none of them reached the swarm to upload. Checking now runs on each disk independently, as the window has always said it did."],
        ["fix", "The out-of-room warning counted torrents that had not been checked yet as if none of their files were on disk, so a list of finished torrents waiting to be checked read as hundreds of gigabytes still to download. Those torrents are now left out of the figure, and the warning says how many it could not count."],
      ],
    },
    {
      version: "0.172.0",
      title: "The terminal line edits like a text box",
      date: "2026-09-29",
      changes: [
        ["fix", "Walking back down the command history with the down arrow landed on mangled commands. Each step measured the line by reading it off the screen, which had not finished drawing the command the previous step wrote, so the wrong number of characters was erased. The walk now tracks what it put there itself, and typing over a recalled command starts the next walk fresh from what is on the line."],
        ["new", "Clicking inside the command you are typing moves the cursor to where you clicked, instead of leaving it at the end of the line."],
        ["fix", "Pasting over selected text replaces the selection and leaves the cursor there. Dragging to the end of a line or starting the drag on the prompt used to cancel the replacement without a word and paste at the cursor instead; the selection is now trimmed to the part of the line you can edit."],
      ],
    },
    {
      version: "0.171.3",
      title: "The sidebar stops forgetting its settings",
      date: "2026-09-29",
      changes: [
        ["fix", "A crash or a sudden restart could wipe the Docked Sidebar's settings — which buttons the rail shows, its width and which edge it sits on — and put every one of them back to its default. The file was emptied before the new contents were written and those contents were still only in a cache, so a machine that went down in between came back to an empty file, which read as no settings at all. Both files are now written beside the old one and forced to disk before they replace it, and the last good copy is kept as a spare in case the file is ever lost anyway."],
      ],
    },
    {
      version: "0.171.2",
      title: "Docked tools stay in your language too",
      date: "2026-09-29",
      changes: [
        ["fix", "A tool opened inside the main window — PC Detective and every other docked tool — came up in English no matter which language was selected, because that view never loaded the translations. The translated text was already there; only this one screen was not asking for it."],
        ["fix", "Icons drew a word instead of a picture in every language but English. Material Symbols draws by name, and the name sits in the page as ordinary text, so translating the page translated the names too — the pop-out button read \"open_in_new\" with its first half in Arabic. Icons are now left alone wherever text is translated, and the 44 glyph names that had been collected as if they were words are out of the language files."],
      ],
    },
    {
      version: "0.171.1",
      title: "Every tool speaks the selected language",
      date: "2026-09-29",
      changes: [
        ["fix", "Every tool's headings, buttons, hints, filters, empty states and accessibility labels now use the selected language instead of leaving most tool screens in English. An automated rendered-screen audit now checks every tool and every language catalog so new static text cannot silently miss localization."],
      ],
    },
    {
      version: "0.171.0",
      title: "Tell us when it breaks, without leaving the app",
      date: "2026-09-28",
      changes: [
        ["new", "A Feedback button in the status bar, reachable from every screen, with a tab for a Problem and a tab for an Idea. One box to write in — the first line becomes the summary — then press send, and you get the report number back if it arrived and a plain reason if it did not."],
        ["new", "The form says who will be able to read what you write before you write it: an idea is posted in public where anyone can read it and vote on it, and a problem report is private to the developers."],
        ["better", "It already knows where you were. Open it from inside Torrents and the report is about Torrents — you never have to say which part of the app you were using, and a report cannot end up filed under the wrong thing because someone guessed from a list. It opens in a window of its own, so it can sit beside the tool you are describing instead of hiding it, and putting it away keeps what you typed — an interruption mid-sentence costs nothing."],
        ["new", "When a window throws an error it did not expect, WinT now says so on its own, with the version, the screen it happened on and the fault itself. The same fault is only reported once, and there is a ceiling on how many can go out in an hour, so a render throwing three times a second stays one report."],
        ["better", "Nothing about a report leaves this PC but what you wrote, the version, the screen and an anonymous number. Anything that reads like a password, a token, a cookie or an address is taken out first, and your Windows account name is taken out of every path — including on the automatic reports, which carry whatever the fault happened to mention."],
        ["fix", "Two icons that had been drawing a word instead of a picture. Material Symbols draws by name, and a name it does not have is drawn as the longest part it recognises followed by the leftover letters — so the diff error line read \"error_outline\" and Go back to this version read \"restore\". The build now refuses a name no icon answers to, rather than shipping it."],
      ],
    },
    {
      version: "0.170.0",
      title: "The packaged build can be your browser too",
      date: "2026-09-28",
      changes: [
        ["fix", "The Store build claims http and https through its package manifest. Before this it only wrote the claim into the registry, and a packaged app's registry writes land in a hive only that app can read — so WinT looked correctly registered to itself while Windows never offered it under Default apps at all, no matter how many times you opened the page. Installing this version puts WinT in the list."],
        ["better", "The registration checklist says so when it is looking at the packaged build, instead of showing a row of ticks that only prove WinT can read its own writes."],
      ],
    },
    {
      version: "0.169.2",
      title: "Still the browser that is playing, for real this time",
      date: "2026-09-28",
      changes: [
        ["fix", "Clicking the browser that is making sound opened the default profile in a new window rather than going to the profile that is playing. Windows names the playing browser as plainly as \"Chrome\", while its windows are named per profile (\"Chrome, Profile 2\"), so the two never lined up and WinT fell back to simply starting the browser again. The two spellings are now matched on the browser they mean, the profile part is used only when Windows actually gives one, and when nothing matches WinT goes to a window of the process that is making sound instead of starting anything."],
      ],
    },
    {
      version: "0.169.1",
      title: "The browser that is playing is the one that opens",
      buildChecksum: "53ec73eb8effbbb12b21af795a604de35c1300af0bc7d41e33762d8a5be326e1",
      date: "2026-09-28",
      changes: [
        ["fix", "Clicking a browser in the sidebar's list of things making sound now brings up the window of the profile that is actually playing, instead of whichever profile's window happened to be in front. A stream only knows which program is making sound, and every profile of one browser is the same program — so WinT now asks Windows which media session that program is playing, and uses the per-profile identity and the track name it reports to pick the window."],
      ],
    },
    {
      version: "0.169.0",
      title: "Link Router shows why Windows will not hand it a link",
      date: "2026-09-28",
      changes: [
        ["new", "Link Router now lists every piece of the browser registration and whether Windows has it: the link handler, the handler's name, being listed as a browser, the claim on http and https, being offered in Default apps, and what Windows currently opens each of the two with. The list opens by itself whenever links are not arriving, names the exact registry location of each line so two PCs can be compared, and says what to do when every line is green but links still open elsewhere."],
        ["better", "WinT registers itself as a browser the way the installed browsers do, adding the InstallInfo key Windows reads to tell an installed browser from a leftover registration, and a friendly name on the link handler. Without those, some PCs never offered WinT under Default apps → HTTPS at all."],
        ["better", "The registration panel names the copy of wint.exe the keys point at, so a link going to another WinT — or the routing being tested by hand, without making WinT the default — is something you can see rather than guess at."],
      ],
    },
    {
      version: "0.168.2",
      title: "The search field names your own shortcut",
      date: "2026-09-28",
      changes: [
        ["fix", "The hint inside the search field shows the shortcut that is actually bound to the command palette — Ctrl+K unless you changed it in Settings › Hotkeys — instead of the fixed Ctrl+F it used to print. Rebinding it updates the hint straight away, and clearing the binding falls back to Ctrl+F, which always works."],
      ],
    },
    {
      version: "0.168.1",
      title: "Store apps are called what they are called",
      date: "2026-09-28",
      changes: [
        ["fix", "A Store app in the rail's notification area is now named and drawn the way the Start menu names and draws it. WhatsApp showed up as \"WhatsApp.Root\" with a blank window icon, because that is what its file says about itself — a packaged app keeps its real name and its picture in the package, not in the exe. The same name now reaches a window's right-click menu, so pinning one no longer keeps the wrong name for good."],
      ],
    },
    {
      version: "0.168.0",
      title: "Every rail button has a right-click",
      date: "2026-09-28",
      changes: [
        ["new", "Right-clicking a button on the sidebar now opens that button's own menu instead of the suggested-apps list, which had nothing to do with whatever was under the pointer. Focus mode offers \"Configure Focus mode…\" and hide or bring back; the clipboard button offers the full Clipboard History tool; WinT offers Help and tools; Flip side names the edge it would move to. The suggested apps are still a right-click on the rail itself."],
        ["new", "Any rail button can be taken off the rail from its own right-click, and a tool shortcut can be removed from there too — the switches were only on the Docked Sidebar page before, which meant opening settings to get rid of one button."],
      ],
    },
    {
      version: "0.167.1",
      title: "Focus mode leaves nothing on the rail",
      date: "2026-09-28",
      changes: [
        ["fix", "A pinned app whose windows Focus mode hid is gone from the sidebar too. Its window row went, but the pin took its place as a dimmed \"start it again\" row — naming the very app that was supposed to be out of sight. The row comes back the moment the windows do."],
      ],
    },
    {
      version: "0.167.0",
      title: "Every window comes back where you left it",
      date: "2026-09-27",
      changes: [
        ["new", "Every WinT window now remembers its size, its place on the screen and whether it was maximized, and opens that way next time. The main window never did — it came back centred at the same size every start — and a workspace wrote its size down where nothing ever read it back. Tool windows, workspaces, popped-out terminals and the main window now all go through one store."],
        ["new", "Close WinT while it is minimized and it starts minimized. Only the main window, and only when WinT is starting itself: clicking a tool always opens a window you can see."],
        ["better", "A window whose screen is gone comes back somewhere you can reach it. What was saved is now measured against the monitors that are actually plugged in — unplug the screen a window was left on, or switch to a smaller one, and the window is squeezed to fit and slid back inside that screen instead of opening onto nothing. If nothing overlaps at all it opens at its normal size in the middle of the main screen."],
        ["better", "The Help screen groups tools the way you look for one: Your code, Network, Inside Windows, Diagnose and protect, Every day, and Convert, encode and hash — each with a count. The old headings put the network tools under \"Core\" and swept most of the rest into one technical heap."],
        ["fix", "The sidebar files the main WinT window as the main window again, instead of filing it under whichever tool happens to be open in it. Visiting Torrents in the main window moved its row into the Torrents group and left it there."],
        ["fix", "The Stats tab in Torrents shows its up and down bars again. The chart was being drawn three pixels tall and clipped, so every range looked empty no matter how much had actually moved."],
      ],
    },
    {
      version: "0.166.2",
      title: "PC Detective keeps the answer it was given",
      date: "2026-09-27",
      changes: [
        ["fix", "A finished sweep no longer ends on “The scan did not finish” with the whole answer dumped as one paragraph. PC Detective now reads the agent's closing report even when the agent forgot to close the code fence, wrote something after it, or had its answer cut off mid-sentence — the findings it had already written are kept and listed as usual, and what it wrote for you to read stays free of the report's own text."],
        ["fix", "A failed sweep always has a way out. “What the agent said” now opens in a panel of its own that scrolls, instead of being glued onto the message — which pushed the buttons off the bottom and left nothing to click. Ask again and Back to the scan stay pinned in view however long the message is."],
      ],
    },
    {
      version: "0.166.1",
      title: "The sidebar names the folder again, not the editor",
      buildChecksum: "faa55a331b099983ddf0e6d4cce0c6f067dc1571881f28f475e5733432a194b9",
      date: "2026-09-26",
      changes: [
        ["fix", "A VS Code Insiders window is listed under the project it has open. It was listed as \"Visual Studio Code\", because \"Insiders\" is part of the editor's own name and was being read as the folder. The same reading now survives a file name with a dash in it, and an editor with no folder open no longer claims one."],
      ],
    },
    {
      version: "0.166.0",
      title: "A switch that makes the window safe to photograph",
      date: "2026-09-26",
      changes: [
        ["new", "Demo mode, in Settings → General. With it on, every project name, group and folder on screen is replaced by a made-up but plausible one, the folder chip shows a stand-in scan root and a project's git remote is left out. It was a line in the source that had to be edited and the app rebuilt; now it is a tick box, kept where the app keeps things that must survive a restart."],
        ["new", "Link Router follows demo mode too. The sites your rules name and the browser profiles they send links to — which on a real PC are usually somebody's name or address — are drawn as stand-ins, on the rules, the suggestions, the browser list and the link you try. The rule you have open for editing still shows its real pattern, because what you type there is what is saved."],
        ["better", "Turning demo mode on or off takes effect at once, in every window that is open, without a rescan. The real names never leave the app — only what is drawn changes, so every button still acts on the real folder, profile and address — and the remembered scan is never written with made-up names in it."],
      ],
    },
    {
      version: "0.165.3",
      title: "What's new opens again",
      date: "2026-09-26",
      changes: [
        ["fix", "What's new comes up again. The last handful of releases were written down in a shape the list could not read, so clicking the version did nothing but leave an error behind the scenes. Those entries have been rewritten, and a line in the wrong shape can no longer take the whole window down with it."],
      ],
    },
    {
      version: "0.165.2",
      title: "It knows its own address now",
      buildChecksum: "ba2b354a03d0e2b16fa9617f62927397bf9c078434a278b3b544c8b9dee46997",
      date: "2026-09-26",
      changes: [
        ["fix", "The engine has stopped trying to connect to this PC. It could already tell it had reached itself, but only once a connection had been made and the greeting came back in its own name — and the attempts that flooded the log never got that far, because they failed at the socket first. The DHT is told our address by every node that answers it, so the engine now simply knows it, and skips those peers without dialling them at all."],
        ["fix", "Copy for support works. Tools opened inside the main window run on a page that never loaded the copying code at all, so the button had nothing behind it however the clipboard was reached."],
      ],
    },
    {
      version: "0.165.1",
      title: "The engine stops phoning itself",
      date: "2026-09-26",
      changes: [
        ["fix", "The torrent engine kept trying to connect to this very PC. Trackers and the DHT hand your own address back to you, and while the engine did notice on arrival that it had reached itself, it never wrote the address down — so it tried again on every announce, on every port it had ever used, burning a connection slot each time and filling the log with hundreds of warnings a second. An address that turns out to be us is now remembered and skipped."],
        ["fix", "Copy buttons work even when the window is not focused. The clipboard the page is given refuses outright unless the document has focus — the normal state for a tool hosted inside another window — so copying now falls back to WinT itself, which owns the window and cannot be refused."],
      ],
    },
    {
      version: "0.165.0",
      title: "What was actually transferred, and a Stats tab to see it",
      date: "2026-09-26",
      changes: [
        ["fix", "Uploaded and Ratio meant nothing and now mean something. The engine counts what it has sent on the running torrent, so every one of those figures went back to zero whenever the engine restarted — which is why a queue of torrents that had been seeding for days all read exactly nought. WinT now keeps its own ledger of what each torrent has really sent and received, and that is what those two columns show."],
        ["new", "A Stats tab in Torrents. It charts what was transferred by the hour over the last 24 hours, 7, 30 or 90 days — uploads above the line, downloads below — and lists which torrents have actually been shared, biggest first, with their ratios. Torrents you have since removed stay in the totals, because what they sent still happened."],
        ["better", "The engine log no longer drowns itself. A peer refusing further connections could produce the same warning hundreds of times a second, which emptied the troubleshooting panel of everything worth reading and buried the health log. Runs of an identical line are now counted and reported once."],
        ["fix", "Copy for support works again, and copying no longer depends on the window having focus — which, for a tool hosted inside another window, it often does not. A copy button that cannot reach the clipboard the modern way now falls back instead of failing silently, and a missing copy helper no longer takes the whole Torrents view down with it."],
      ],
    },
    {
      version: "0.164.3",
      title: "A calmer list of who is using the line",
      date: "2026-09-26",
      changes: [
        ["better", "Each app's download and upload in Which apps are using it is now an average over the last five seconds instead of whatever the most recent second happened to hold. Traffic at that scale is all bursts and gaps — a program steadily pulling a video reads nothing on the tick between two chunks — so the figures were jumping about far more than the traffic was."],
        ["better", "An app that has done something recently stays on the list through its quiet seconds, for eight seconds after its last burst, instead of dropping out and reappearing. Whether it belongs on the list is judged on its busiest second in the window, so nothing is lost to the averaging."],
      ],
    },
    {
      version: "0.164.2",
      title: "The app list can be ranked by download or by upload",
      date: "2026-09-26",
      changes: [
        ["new", "Which apps are using it can now be ordered by download or by upload instead of by both together. The choice also decides which apps appear at all, so \"Upload\" is a list of what is actually uploading — a saturated upload is usually one program syncing or seeding, and it is rarely near the top of the busiest list. The ranked side is drawn brightest, and the choice is remembered for next time."],
      ],
    },
    {
      version: "0.164.1",
      title: "Pages that draw but answer nothing",
      date: "2026-09-26",
      changes: [
        ["fix", "A tool page could come up looking perfectly normal — buttons lighting up under the pointer — while every click did nothing. The theme was being applied to the page with a line that reads the document before there is one, which is exactly what an opening window and a reload both do, and the error it threw took the rest of that page's start-up with it, including the bridge every tool needs to reach WinT. The theme is now set the moment there is a document to set it on, whenever that is."],
        ["fix", "Opening a tool twice in quick succession no longer loads it twice. Switching back to a tool before it had finished loading fetched and ran its whole file a second time, leaving two copies of it running against one window, and could leave the copy on screen with nothing listening to it at all."],
        ["better", "A tool that fails while starting up now says so where it would have drawn, instead of leaving an empty panel that looks like it is still loading."],
      ],
    },
    {
      version: "0.164.0",
      title: "Speed Test says which apps are using the line",
      date: "2026-09-26",
      changes: [
        ["new", "Speed Test now names the programs behind the live meter. Every process holding a connection to somewhere off this PC is listed with what it is moving down and up, how many connections it has and a few of the addresses it is talking to, busiest first and updated every second — so a line that is mysteriously full stops being a mystery."],
        ["new", "Windows only counts bytes per process for an administrator, so each app's figures start as its share of the adapter's real total, worked out from how much it read and wrote, and every row says \"estimate\" while that is what it is. \"Measure exactly\" asks for administrator rights once, for a small helper that reads the TCP stack's own per-connection counters; those rows then say \"measured\". WinT itself still never runs elevated, and the helper stops when the tool is closed or after thirty minutes."],
      ],
    },
    {
      version: "0.163.1",
      title: "The peer port moves off the ports Windows keeps for itself",
      date: "2026-09-26",
      changes: [
        ["fix", "Seeding still did not work, because the port the engine settled on was one Windows had reserved. Windows keeps separate lists of reserved ports for TCP and UDP, and Hyper-V and WSL reserve wide blocks of the high range in one but not the other — so the port took a TCP listener and refused a UDP one, the engine carried on with TCP alone, and peers behind a router had no way in. The port is now chosen from the band below that range, and it is tested for both TCP and UDP before it is kept. A port that becomes reserved later — the reservations move when the machine reboots — is noticed at start-up and replaced."],
        ["new", "Incoming connections says which way peers can actually arrive. It reads \"TCP+UDP\" when all is well, and when UDP could not be opened it says so plainly instead of leaving a queue of seeding torrents sitting at zero with no explanation — which is how the fault above went unnoticed for a day."],
      ],
    },
    {
      version: "0.163.0",
      title: "Seeding works behind a router, the way other clients do",
      date: "2026-09-26",
      changes: [
        ["fix", "Torrents can be seeded from behind a home router again. The engine was speaking only TCP, and a router will not carry an unsolicited incoming TCP connection to a PC that never asked for one — so finished torrents sat at zero upload however many peers were in the swarm. It now also speaks uTP, which is BitTorrent over UDP: the same announces the engine already sends open the way back in, and peers arrive without a thing being configured. It is how uTorrent and qBittorrent manage it on the same connection."],
        ["better", "The Incoming connections panel no longer sends you to your router first. Uploads starting on their own is now the expected case, so it says to give it a few minutes, and only suggests forwarding the port if it really does stay at zero."],
      ],
    },
    {
      version: "0.162.1",
      title: "The sidebar stops losing the order you put it in",
      date: "2026-09-25",
      changes: [
        ["fix", "Rows wandered out of the group they were put in. A row keeps its place by what the window is, and reading that identity from Windows can quietly fail — when it did, the row was a stranger to the rail, so it was dropped at the top, above every divider, and saved there. An app filed under a divider and closed to the tray, WhatsApp among them, came back above it. An identity once read is now kept for as long as the window is open, so a failed read costs nothing."],
        ["fix", "Popped-out WinT tools came back in a different order every time. All of them are one app as far as Windows is concerned, so each was only \"the first\" or \"the second\" WinT window and they traded places. A tool now holds its place by its own title."],
        ["fix", "Two windows of the same app — browser profiles above all — swapped places whenever the rail was reloaded, because which of them was \"the first\" followed the order the windows had last been used in. It now follows the windows themselves."],
        ["fix", "A window of an app the rail already knows now opens beside that app's other windows instead of at the top of the list."],
        ["fix", "A drag, a new divider and a rename are written to disk the moment they happen, and anything still waiting is written before the rail closes or hides — a drag made a second before the rail went away was simply gone."],
      ],
    },
    {
      version: "0.162.0",
      title: "Seeding torrents can finally be reached",
      date: "2026-09-25",
      changes: [
        ["fix", "Finished torrents seeded to nobody. The engine let Windows pick whichever port happened to be free each time it started, so the port peers were told to connect back on was a different one on every run — no router forward and no firewall rule could follow it, and nothing outside could ever open a connection. A seeding torrent never dials out, so every one of them sat at zero upload looking perfectly healthy. The engine now keeps one peer port for good, and asks the router to open it."],
        ["new", "Settings has an Incoming connections panel showing that port. It says when several torrents are seeding and none are uploading — which means nothing outside can reach you and the port needs forwarding — and it says when the port the engine wanted was taken by something else, so you forward the one it actually got."],
      ],
    },
    {
      version: "0.161.3",
      title: "Giving way no longer caps you at whatever it saw first",
      date: "2026-09-25",
      changes: [
        ["fix", "Giving way was holding downloads at the fastest speed it had happened to see, even with a much higher limit set and nothing else using the connection — so a line that was never filled stayed capped at whatever the first download reached, and could never be caught going faster. With nothing else wanting the connection the engine now gets exactly the limit you set, and the ceiling rises as the line proves itself."],
        ["better", "The speed sliders stop at what your connection can actually carry instead of offering speeds it cannot reach, and the top of the slider says roughly what No limit comes to. The live line under the switch now names which limit is doing the deciding, so a cap that is neither your setting nor your line’s speed explains itself."],
        ["fix", "The Measure button in Torrents and the Run button in Speed Test have their icons back. Each was being written over by its own label."],
      ],
    },
    {
      version: "0.161.2",
      title: "The hidden taskbar stays hidden",
      date: "2026-09-25",
      changes: [
        ["fix", "A taskbar hidden completely came back the first time the pointer touched the bottom of the screen, and stayed back. Windows reveals an auto-hidden taskbar by showing its window again, which undid the hiding; WinT now hears about that the instant it happens and hides it again, so the edge no longer brings it out."],
      ],
    },
    {
      version: "0.161.1",
      title: "A taskbar that stays hidden",
      date: "2026-09-25",
      changes: [
        ["new", "The docked sidebar can now hide the Windows taskbar completely. Auto-hiding only slid it off the edge, and Windows brought it straight back over the rail every time an app wanted attention with a notification; hidden completely, nothing reveals it. The new checkbox sits under \"Hide the Windows taskbar\" in the Docked Sidebar tool, and says how to get the taskbar back if WinT ever stops responding while it is on."],
        ["fix", "A taskbar WinT was holding hidden is put back on the next start, even if the run that hid it never got to finish — as well as after a lock, a sleep or an Explorer restart, which used to bring it back on their own."],
      ],
    },
    {
      version: "0.161.0",
      title: "Torrents get out of the way, and a Speed Test to prove it",
      date: "2026-09-25",
      changes: [
        ["new", "Torrents can now give way to everything else. Turn on \"Give way to other apps\" under Settings and the engine is pulled back the moment anything else wants the connection — a call, a page, an update — and takes the line back as soon as they are done. The panel says what it is doing while it does it: what the rest of the PC is using, and what the engine is being held to."],
        ["new", "The speed limits are sliders now, with a Measure button beside them that tests the line and uses the answer as the ceiling. Until you measure it, WinT learns one anyway: the fastest the connection has actually been seen to run is remembered and used."],
        ["new", "A Speed Test tool, on its own. It measures download, upload and — the number that actually decides whether a call survives a download — how much the round trip grows while the line is full. Under it, a live meter of what this PC is moving right now, straight from the adapter's own counters."],
      ],
    },
    {
      version: "0.160.0",
      title: "The torrent engine can stay on",
      date: "2026-09-25",
      changes: [
        ["new", "Torrents now has a Start with WinT switch, under Settings next to the engine. With it on, the engine comes up with WinT and keeps downloading and seeding whether or not the Torrents tool is open — and it is still on the next time you start, which is what the switch on Home was missing."],
        ["better", "The Torrent engine switch on Home is now that same choice. Turning it off stops the engine and keeps it off; turning it on brings it back and leaves it on. Until now it forgot every time WinT closed, so the switch was off again on the next start."],
        ["fix", "A message in a torrent's file list — such as the engine not answering in time — is readable again. It was being squeezed into the width of the tick column and came out one word per line."],
      ],
    },
    {
      version: "0.159.12",
      title: "The link chooser opens again, and links open sooner",
      date: "2026-09-25",
      changes: [
        ["fix", "No more black console box flashing up next to the chooser. Windows opens a link by starting a fresh WinT that hands the URL to the one already running and exits, and that short-lived copy was being given a console window of its own. It now lets go of it the moment it starts."],
        ["better", "Browsers are started with no console of their own either, and with nothing left plumbed to WinT, so a browser that logs to its output no longer keeps a handle open for as long as it runs."],
        ["better", "Picking a browser starts it straight away. Writing down an answer you asked to be remembered used to happen first, so every click paid for a read and a write of the rules file before the link began opening. The rule is still saved — it just happens behind the browser that is already coming up."],
        ["fix", "Clicking a link no longer leaves the chooser stuck on \"Reading the browsers on this PC\". The window was failing before it ever got as far as asking Windows what is installed, so it sat on its placeholder forever with no browsers, no rule choices and no way forward but Cancel. It now lists your browsers and profiles as it always meant to."],
        ["fix", "A second link that arrives while the chooser is already open is noticed again, instead of waiting behind a window that had not been allowed to hear about it."],
      ],
    },
    {
      version: "0.159.9",
      title: "Torrents survive being popped out and back in",
      buildChecksum: "4402c5da46c76faee8adb58607109c73b6bc2d37d4d4e5df04c9fc54e146791b",
      date: "2026-09-25",
      changes: [
        ["fix", "Popping the Torrents window out, or back into the dock, no longer leaves the transfer list looking almost empty with a few rows stranded at the bottom. The list now redraws whenever its viewport changes size, so a resized or re-docked window shows the torrents that belong where you are scrolled to. The file list inside a torrent behaves the same way."],
      ],
    },
    {
      version: "0.159.8",
      title: "Back returns to the spot you left",
      date: "2026-09-25",
      changes: [
        ["better", "Going back - or up, or through a crumb - now returns a folder to where you had scrolled to, instead of to the first file. Every folder visited keeps its place for as long as the window is open, so stepping into a folder halfway down a long list and back out again costs nothing."],
        ["fix", "The folder you came from is selected and brought into view again even in a folder of thousands of files, where the row had not been drawn yet and so was never found. When it has to be scrolled to, it now lands in the middle of the list rather than at the very edge."],
      ],
    },
    {
      version: "0.159.7",
      title: "The keyboard works in a folder as soon as it opens",
      date: "2026-09-25",
      changes: [
        ["fix", "Ctrl+A now selects everything in a folder you have just opened, instead of doing nothing until you click a file first. The list only takes the keyboard when nothing else is using it, so a name being typed in the filter box or a folder picked in the tree still keeps it."],
        ["fix", "Ctrl+V pastes into the folder you just navigated to, without having to click an empty spot in it first. The same goes for Ctrl+C, Ctrl+X, Ctrl+Shift+N and the arrow keys."],
      ],
    },
    {
      version: "0.159.6",
      title: "Shift+Page Down selects a round hundred",
      date: "2026-09-25",
      changes: [
        ["fix", "Shift+Page Down now selects exactly a hundred rows counting the one you clicked, not a hundred and one. The jump moved a hundred rows and then took both ends of the range, so every press came out one over; it now lands wherever the count needs it to."],
        ["better", "Pressing it again takes the count to two hundred, three hundred and so on, and Shift+Page Up gives a hundred back at a time, stopping at the row you started from instead of running past it into the other direction."],
      ],
    },
    {
      version: "0.159.5",
      title: "Files stays where you were looking",
      date: "2026-09-25",
      changes: [
        ["fix", "Dragging files out of Files no longer throws the list back to the top. The folder is re-read the moment something leaves it, and that re-read blanked the rows to skeletons for an instant - long enough for the view to lose its place, while the selection stayed behind on rows now far below."],
        ["better", "A folder that changes underneath you - something dropped in, moved out, renamed by another program - is now re-read in place, without the rows flickering away and back."],
        ["better", "Files remembers how far down it is scrolled, so popping a folder out into its own window opens it where you were looking rather than at the first file."],
      ],
    },
    {
      version: "0.159.4",
      title: "Holding Shift+Page Down keeps selecting",
      date: "2026-09-25",
      changes: [
        ["fix", "Holding Shift+Page Down, or pressing it again, now keeps taking the next hundred rows. Redrawing the list as it scrolled took the focused row out from under the keyboard, so every press after the first went nowhere and the selection stopped growing."],
        ["fix", "Shift+Page Down in a folder nothing has been clicked in yet now selects the block it promises instead of a single row."],
      ],
    },
    {
      version: "0.159.3",
      title: "Grab a hundred files at a time in Files",
      date: "2026-09-25",
      changes: [
        ["new", "Shift+Page Down now extends the selection by a hundred rows at a time, so picking a known block out of a folder of thousands takes a few presses instead of a long drag. Press it again for the next hundred; Shift+Page Up gives them back. Plain Page Up and Page Down still move by what fits on screen."],
        ["new", "Ctrl+Shift+Page Down and Ctrl+Shift+Page Up take the next hundred without dropping what was already selected, so blocks from different parts of a folder can be collected in one go."],
        ["better", "Arrow keys, Home, End and Page Up/Down also work when the list itself has the focus - after clicking the empty space under the last row - starting from whatever is selected instead of doing nothing."],
        ["fix", "Jumping a long way down a folder of thousands of files no longer loses the keyboard. The row being jumped to had not been drawn yet, so the focus fell back to the page and the next key press went nowhere."],
      ],
    },
    {
      version: "0.159.2",
      title: "Files scrolls smoothly through folders of thousands of items",
      date: "2026-09-25",
      changes: [
        ["better", "Scrolling a folder with thousands of files is smooth again. The list was re-filtering and re-sorting every item on every frame of the scroll, so a folder of 6,500 files stuttered the whole way down; the order is now worked out once and reused until the folder, the filter or the sort actually changes."],
        ["better", "The rows on screen are only rebuilt when the scroll actually reaches a new row, instead of on every pixel of movement."],
        ["better", "With thumbnails on, scrolling no longer restarts the preview queue on every frame - it picks up once the scroll comes to rest, so the pictures fill in while the list keeps moving."],
      ],
    },
    {
      version: "0.159.1",
      title: "Torrents stop getting stuck waiting to check",
      date: "2026-09-25",
      changes: [
        ["fix", "Torrents no longer sit on \"Waiting to check\" forever. Pausing one while it was hash-checking left it in a state the queue could never start again, so it waited out the whole session without downloading; those torrents now get put back in line for the checker."],
        ["fix", "A torrent that is still being checked no longer takes a download slot from the queue before anyone knows whether it is already finished."],
        ["better", "A torrent you paused while it was checking now says \"Paused\" instead of claiming it is waiting to check."],
      ],
    },
    {
      version: "0.159.0",
      title: "Suggestions get a page, rules save themselves",
      date: "2026-09-24",
      changes: [
        ["new", "Sites worth a rule has a page of its own, next to Rules and Settings, with the box for trying a link on it. It was a panel inside the Everything else rule, which is not what either of them is about."],
        ["new", "A suggestion now shows the profiles it read off the machine as ticks. Untick one before adding and the rule is made without it — and the row stays on the page once it has been added, so a rule that guessed four profiles can be cut to three where it was made."],
        ["new", "Everything else is a rule like any other: it takes several browsers, not one. Tick none and links ask between every browser, tick one and they open there, tick a few and the chooser offers those and nothing else."],
        ["better", "Rules save themselves. There is no Save button and no Cancel: what you type and tick is the rule, written as you make it, and the list beside it keeps up."],
        ["fix", "Ticking or unticking a single profile under a browser in Settings now saves. Only the browser heading, which takes every profile at once, was being acted on; a tick on one profile went nowhere and came back off."],
        ["fix", "Choosing which browsers a rule may send a link to works again for the same reason."],
        ["fix", "Ticking a browser in Settings no longer throws the page back to the top. Only the list itself is redrawn, so the row you just ticked stays under the pointer."],
        ["better", "The link chooser remembers the browser you last answered with, and whether you were making rules by domain or by page, in a file WinT writes and flushes itself. It kept them in the webview's own storage, which is written when the webview gets round to it — and the chooser closes the instant a link is answered, so the answer it had just been given was the one most likely to be lost."],
      ],
    },
    {
      version: "0.158.3",
      title: "Checking files stops accusing the wrong torrent",
      date: "2026-09-24",
      changes: [
        ["fix", "Checking one torrent's files no longer leaves another one reporting File state changed. An unfinished download is read from end to end during a check, and the parts that have not arrived yet were being read as files that had gone missing."],
      ],
    },
    {
      version: "0.158.2",
      title: "The search box says how to get to it",
      date: "2026-09-24",
      changes: [
        ["better", "Ctrl+F is written in the search field itself, so the way to land the caret there is visible rather than something to know. It steps aside as soon as you are typing."],
        ["better", "The search field is a little wider than in the last version."],
      ],
    },
    {
      version: "0.158.1",
      title: "A narrower search box",
      date: "2026-09-24",
      changes: [
        ["better", "The search field in the title bar is half the width it was, leaving more of the bar to grab the window by."],
      ],
    },
    {
      version: "0.158.0",
      date: "2026-09-24",
      title: "Every link goes where you meant it to",
      changes: [
        ["new", "Link Router, a new tool: make WinT the default browser and it never shows a page itself - it sends each link to the browser and the profile you chose for that site. Work links to the work profile, everything else to your own, without ever checking which window you are in first."],
        ["new", "A link from a site with no rule yet puts up a chooser: pick a browser with the arrows or a number key, and say whether to remember it. What each choice would mean is written out rather than named - x.com + *.x.com, x.com only, or the address itself - so there is nothing to work out before answering. Cancel, the close button and Esc all leave without opening anything and without writing anything down."],
        ["new", "A rule can name several browsers instead of one. Links for a site that genuinely belongs in whichever browser you are already thinking in put the chooser up with just those two or three on it, and one keypress settles it - or settles the rule for good."],
        ["new", "Settings for which browsers WinT may use at all. Untick a whole browser - or one profile of one - and it stops being offered anywhere: not in the chooser, not when writing a rule, not in the suggestions. A PC that has collected four browsers and eight profiles stops showing all eight every time a new site comes up."],
        ["new", "Or skip the question entirely: name one browser as where anything with no rule goes, and only the sites you have written rules for are treated specially. The status bar still says where each one went, so a site that should have had a rule of its own is easy to notice."],
        ["new", "Hold Shift while clicking a link and you are asked anyway, whatever the rules say - and the chooser then offers to settle the rule it overrode rather than writing a second one beside it. Ctrl or Alt instead, or nothing at all, if you would rather."],
        ["new", "\"Everything else\" sits at the top of the rules as a rule in its own right - because that is what it is, the one every link falls through to. Selecting it opens the settings, and its line says what it currently does without opening anything."],
        ["new", "Set up from the browsers you already have. WinT offers one rule per site, pointed at the profile that site belongs to, from three things it can see: the tab in front of you in each window, the tabs each Chrome or Edge profile has open, and the sites each profile has actually been used for over the last two months. Add them one at a time or all at once, and each row says why it is being offered - open now, or 40 visits."],
        ["new", "Settings is its own page now, next to the rules rather than buried in one of them: whether Windows opens links with WinT at all, which browsers and profiles WinT may use, and the override key."],
        ["new", "The rules list shows which rule has actually been used and how often, and a box to try an address against the rules before a real link depends on it."],
        ["better", "Chrome, Edge, Brave, Vivaldi, Opera and Thorium profiles are listed by the name you gave them rather than by their folder, and Firefox, LibreWolf, Waterfox, Zen and Floorp profiles are read from their own profile list."],
        ["better", "A routed link opens nothing of WinT's own - no window comes forward and nothing is stolen from the browser - but the status bar still names where the link went for a moment afterwards."],
      ],
    },
    {
      version: "0.157.12",
      date: "2026-09-24",
      title: "Open a file and the app for it opens",
      changes: [
        ["fix", "Double-clicking a file in a torrent's contents now opens it with the app registered for that kind of file. It was asking Windows Explorer to browse the file instead, which only ever worked for a zip while Windows own the .zip association - with WinRAR or 7-Zip installed, Explorer refused it as access denied. Files opened the same way and is fixed with it; it had not shown the fault because it browses an archive itself rather than handing it to Windows."],
      ],
    },
    {
      version: "0.157.11",
      date: "2026-09-24",
      title: "Torrents come back in a second",
      changes: [
        ["fix", "Opening Torrents took minutes, and often never finished, because the engine opened every file of every saved torrent before it would report a single one as ready - around thirty thousand files here, on an external USB disk, one torrent at a time while everything else waited behind it. One torrent of 7,685 files cost a minute and a half on its own. Files are now opened when a piece of them is actually read or written, which for a finished torrent means when a peer asks for one. The same sixteen torrents now come back in a second."],
        ["better", "The engine can be told which DHT port to use, so a second one can be run against a copy of the saved torrents to measure a start-up without disturbing the transfers being looked into."],
      ],
    },
    {
      version: "0.157.10",
      date: "2026-09-24",
      title: "The engine says which build it is",
      changes: [
        ["new", "The Engine tab now names the exact program the running engine was started from and when that file was built, and the same line is in what the copy button puts on the clipboard. Whether a change had actually reached the running engine was previously a matter of inference - and inferring it wrongly sends you hunting for a fault in code that is not being run."],
      ],
    },
    {
      version: "0.157.9",
      date: "2026-09-24",
      title: "A torrent that is back no longer says it is waiting",
      changes: [
        ["fix", "Torrents that had already been read back in could sit in the list saying they were waiting for the engine, while the engine's own log showed them loaded seconds earlier. The placeholder was being matched against the rows that had something to report rather than against what the engine actually holds, so a torrent that was there but had not said anything yet got a placeholder laid back on top of it. The count above the list is now taken from the same rows, so the line and the list can no longer disagree."],
        ["better", "Development builds run the engine from a copy of the built file, so a rebuild is no longer refused while an engine is running - and can no longer leave the previous engine in place while appearing to have replaced it."],
      ],
    },
    {
      version: "0.157.8",
      date: "2026-09-24",
      title: "The Engine tab reads properly, and a stuck start-up names itself",
      changes: [
        ["better", "The Engine tab now takes the whole width of the window and its log fills the height under the panel above it, instead of being squeezed into the narrow column the settings controls use. Lines are no longer broken mid-word: the log scrolls sideways, the way a log is meant to be read."],
        ["new", "A start-up that has not finished now says which torrents it is still waiting for, by name, every ten seconds - and any stage of reading one back that takes more than three seconds says so while it is still in it. A torrent that never arrives used to leave nothing in the log at all, because the engine only wrote a line once one had finished arriving."],
      ],
    },
    {
      version: "0.157.7",
      date: "2026-09-24",
      title: "An Engine tab that says what the engine is doing",
      changes: [
        ["new", "Torrents has a third tab, Engine: what the engine is, how long it has been up and everything it has written, as it writes it. The engine is a separate program and its own account of itself was only reachable inside a warning panel - there when something had already broken, and nowhere to be found when you simply wanted to see what it was up to."],
        ["new", "One Copy for support button on that tab puts the whole picture on the clipboard: the engine's state, every torrent with its status and progress, and the log."],
        ["better", "The engine keeps 500 lines of its output instead of 40, so a whole start-up fits in the log rather than the last few seconds of one."],
        ["better", "Reading a saved torrent back in now records how long each part of it took - waiting for a work permit, opening the files, saving, starting - on the engine's own log line for that torrent. A slow start-up can be read off the log instead of guessed at."],
      ],
    },
    {
      version: "0.157.6",
      date: "2026-09-24",
      title: "The saved torrents come back in seconds",
      changes: [
        ["fix", "Opening Torrents with a list of saved torrents took minutes to get going, a couple of rows at a time, with rows stuck on Checking files at 0 per cent that were not reading anything at all. Each torrent being read back held one of the engine's few work permits while waiting for an operation - loading its saved piece map - that needed a permit of its own, so the queue could only inch forward as permits happened to come free. The permit is now held only for the work it is there to bound, and the list comes back in seconds."],
        ["better", "The limit on how many torrents may hash-check at once is now the number the app asks for. The engine took the setting and then ignored it, checking one at a time whatever it was told."],
      ],
    },
    {
      version: "0.157.5",
      date: "2026-09-24",
      title: "Every saved torrent is in the list from the start",
      changes: [
        ["new", "The Torrents list now holds every torrent the app has saved from the moment it opens, read straight off disk - name, size and folder - instead of appearing one at a time as the engine got to them. A torrent the engine has not picked up yet sits there greyed, saying it is waiting for the engine, and turns into the real row in place."],
        ["fix", "The list no longer warns that updates have stopped while the engine is plainly working. Reading a saved torrent back in holds the engine's thread for as long as its files take to check, so updates can be seconds apart - and the page was treating that gap as silence and offering to restart an engine that was busy."],
      ],
    },
    {
      version: "0.157.4",
      date: "2026-09-24",
      title: "A folder that could not be dragged from",
      changes: [
        ["fix", "Files could end up in a folder nothing could be dragged out of. Opening any folder also opens its parents in the tree, and the path for each of those was built by adding a separator to one that already ended in it - so a branch under a drive became D: followed by two separators. Windows reads, lists and watches such a path exactly like the real one, which is why the folder looked normal, but the shell refuses to identify anything inside it: dragging a file out did nothing at all, with no cursor and no error. Opening a folder from another tool, such as Torrents, was one way in."],
        ["fix", "Every path is now tidied as it is opened, whoever it came from, so a folder saved from last time or kept as a bookmark cannot carry the fault forward."],
      ],
    },
    {
      version: "0.157.3",
      date: "2026-09-24",
      title: "The music player opens the window that is playing",
      changes: [
        ["fix", "Clicking the app name under the track in the sidebar now brings up the window the sound is actually coming from. With a browser it used to raise whichever of its windows happened to be in front - the wrong profile and the wrong window. It now matches the profile the track is playing in, the window whose title carries the track, and the window belonging to the process holding the audio, so a background tab in another profile is still found."],
      ],
    },
    {
      version: "0.157.2",
      date: "2026-09-24",
      title: "Torrents are on screen while their files are checked",
      changes: [
        ["new", "The Torrents list now appears straight away and fills in as your saved torrents are read back, each row saying Checking files and how far through it is. The engine used to read and hash-check every saved torrent before it would answer anything at all, so a long list meant minutes of an empty page - and no way to tell slow work from a stuck engine."],
        ["better", "While the rest of the queue is still being read back, a quiet line above the list says how many more are coming. The torrents already listed are live throughout: they can be paused, opened or removed while the others arrive."],
        ["better", "Building the engine during development now says when an engine from an earlier run is still holding the file, instead of failing with a bare access-denied and leaving the old engine in place - which meant a change could be built and never actually run."],
      ],
    },
    {
      version: "0.157.1",
      date: "2026-09-24",
      title: "The trail goes where it says",
      changes: [
        ["fix", "Clicking a folder in the new address trail landed on a path with a doubled separator, because the drive root already ends in one. The folder still opened - Windows forgives that everywhere except the one place it matters - but the shell could not turn anything inside it into an item, so dragging files out of that folder did nothing at all: no drag, no cursor, no error. The trail builds the path properly now."],
        ["fix", "A network path's trail starts at the share, which is the shallowest place it can actually open. It used to offer the server on its own, which is not a folder."],
      ],
    },
    {
      version: "0.157.0",
      date: "2026-09-24",
      title: "A starting torrent engine says how far it has got",
      changes: [
        ["fix", "A torrent engine that was simply still starting no longer looks broken. The page warned that the engine had sent no torrent data and offered to restart it, which would have thrown away the checking it had already done. It is shown as work in hand now, and a restart is only offered once the start-up has genuinely stopped getting any further - after ten minutes without progress, with how long it has been stuck."],
        ["fix", "The troubleshooting details you copy out of the Torrents tool now carry the app's version instead of \"unknown\". The tool runs in a webview of its own, which never had the version list loaded, so it had nothing to read."],
      ],
    },
    {
      version: "0.156.0",
      date: "2026-09-24",
      title: "The sidebar keeps the order you gave it",
      changes: [
        ["fix", "The order of the rows on the docked sidebar, the apps pinned to it and its dividers are now saved the way everything else you change is - written to disk before the save is called done. They were kept in the webview's own storage, which Windows writes out whenever it feels like it, so a row dragged shortly before the sidebar closed was simply gone the next time it opened. Whatever order you already had is carried over on the first start."],
        ["fix", "A window now comes back to the group you left it in. Each row remembers which divider it was under, not just which rows it sat between, so an app closed for the day no longer turns up in a different group because the windows around it happened to be closed at the time."],
        ["fix", "Two windows of the same app no longer fight over one place. A window was remembered by how many of that app's windows were open when it appeared, so closing one and opening another handed the new window a place another row was already using, and the same two windows swapped places between restarts."],
        ["better", "Cursor and Windsurf windows are told apart by the project open in them, the way VS Code windows already were, so each keeps its own place on the rail. Edge and Chrome profiles were already separate - a work profile and a private one can sit in different groups."],
      ],
    },
    {
      version: "0.155.2",
      date: "2026-09-24",
      title: "A tool can reach the status bar again",
      changes: [
        ["fix", "Anything a tool reported about what it was doing - and every error it tried to show you - was being thrown away. A tool runs in a webview of its own, and its route to the status bar was three empty functions, so the bar sat on Idle while a tool was working or failing. Those lines arrive now, under the name of the tool that sent them, and a tool that is reloaded no longer leaves its last line stuck there."],
        ["better", "When a drag out finds nothing Windows recognises, it now names how many items were asked for and the first path it choked on, instead of only saying there was nothing to drag."],
      ],
    },
    {
      version: "0.155.1",
      date: "2026-09-24",
      title: "Dragging files out says what happened",
      changes: [
        ["fix", "Dragging files out of Files could do nothing at all - no drag cursor, no error, no sign the gesture had been noticed. Windows will not start a drag from a thread that was never put into an OLE apartment, and it reports that only through a return value the app was throwing away. The apartment is entered now, and a refusal is reported instead of discarded."],
        ["better", "A drag out now shows a line while it is in flight - the file's name, or how many items are moving - and says so when nothing accepted the drop. The pointer belongs to Windows for the length of a drag, so this is the only way the window can tell you the gesture was taken."],
      ],
    },
    {
      version: "0.155.0",
      date: "2026-09-24",
      title: "The path in Files is a trail you can click",
      changes: [
        ["new", "The address in Files is now a row of folders rather than one long string. Click any part of the path to jump straight to it - two folders up is one click, not two presses of Up."],
        ["better", "Clicking the bar itself still turns it back into the plain path, selected and ready to be typed over or pasted into, which is what Ctrl+L has always done. Enter goes there, Escape puts the trail back."],
        ["fix", "Dragging files and folders out of Files works again - into the browser, into Explorer, anywhere. Rubber-band selection had taken the gesture over: pressing on a row and moving started a rectangle instead of a drag, so no drag ever began and no drag cursor ever appeared. Pressing on a row is a drag again, and the rectangle starts from the blank space around the rows."],
      ],
    },
    {
      version: "0.154.1",
      date: "2026-09-24",
      title: "The torrent lands where Torrents is",
      changes: [
        ["fix", "Opening a .torrent file or a magnet link now brings up the Torrents window you actually have open. If Torrents is in a window of its own, that window comes forward with the new torrent in it; otherwise the main window comes forward on the Torrents tool, as before."],
      ],
    },
    {
      version: "0.154.0",
      date: "2026-09-24",
      title: "Sleeping is not a fault",
      changes: [
        ["new", "The troubleshooting panel in Torrents has a Copy button, which puts the whole picture on the clipboard: the app version, what the engine says about itself, how many torrents it has, and its recent output."],
        ["fix", "The troubleshooting panel no longer vanishes while you are selecting text in it. The banner was rewritten from scratch on every engine update, several times a second while anything was wrong, which threw away the selection and folded the panel shut; it is now only rewritten when what it says has actually changed, and it stays unfolded once you open it."],
        ["fix", "Torrents no longer sits behind a Restart button for an engine that is running. Opening the tool while the engine was still reading its saved torrents timed out after eight seconds and was reported as an engine that would not start - a verdict the page then kept for ever. A slow start is now left to the watchdog, and a page that thinks the engine is not running checks again every few seconds instead of believing it."],
        ["fix", "Waking the machine no longer kills the torrent engine. Time spent asleep was counted as time the engine said nothing, so it was declared unresponsive the moment the PC came back - and the restart threw away the resume and began hash-checking every torrent again, twice in a row this morning."],
        ["fix", "A missed heartbeat is now checked before anything is killed. The engine is asked directly, and an engine that answers is left alone - so WinT being busy for a few seconds, which can lose the beats on its way in, no longer costs you a restart."],
        ["better", "Starting the engine says what it is doing. Reading the saved torrents and checking the files already on disk takes minutes on a long list and produces no updates at all, which used to read as \"no updates have arrived\". It now says it is starting, and how many torrents it is working through."],
      ],
    },
    {
      version: "0.153.0",
      date: "2026-09-23",
      title: "A word before the disk fills up",
      changes: [
        ["new", "Torrents warns above the table when finishing everything would need more room than a drive has, saying how much each drive is short. Counted per drive, because what matters is the one that runs out, and it counts paused and queued torrents too - they are still going to want the room."],
      ],
    },
    {
      version: "0.152.0",
      date: "2026-09-23",
      title: "Columns keep the width you gave them",
      changes: [
        ["better", "Torrents opens on a more useful table out of the box: Mark, Name, Size, Done, Status, Completed, Down, Up and Folder, sorted by completion date so everything still running sits at the bottom. Connected is still there in the column picker."],
        ["better", "Every column in Torrents now stays exactly as wide as you made it. Name is the one that gives and takes: it uses whatever the others leave, so resizing the window or opening and closing the detail pane changes how much of a name you see and nothing else. Name has no resize handle of its own any more, because it no longer has a width of its own."],
      ],
    },
    {
      version: "0.151.0",
      date: "2026-09-23",
      title: "The Mark column comes back",
      changes: [
        ["fix", "The Mark column no longer disappears from Torrents. A saved column layout now records which columns you switched off, so a column that did not exist when you saved it is simply one you never switched off: it shows up, and unticking it still sticks."],
        ["fix", "The Torrents table no longer draws one column out of step, with the last one dropped onto a line of its own underneath. A switched-off column was still taking a place in the row."],
        ["fix", "Sorting Torrents by Completed puts the unfinished ones where they belong again - they have no date because they are still to come, so they sort as the newest rather than being pinned to the bottom whichever way round you sort."],
      ],
    },
    {
      version: "0.150.0",
      date: "2026-09-23",
      title: "Windows and columns stay where you put them",
      changes: [
        ["better", "Every tool window now reopens at the size and on the screen you left it, maximized if it was maximized, instead of the same default box every time."],
        ["fix", "Torrents' column widths, order and sort are saved the moment you change them, and to disk rather than to the webview's own storage - which is why a column you had just resized came back at its old width."],
        ["new", "Torrents has a Folder column showing where each download is being written. Click it to open that folder in Explorer."],
      ],
    },
    {
      version: "0.149.0",
      date: "2026-09-23",
      title: "Draw a box around the files you want",
      changes: [
        ["new", "Files lets you drag a rectangle across the list to select everything it touches. Start anywhere in the list - including the blank area under the last row on a tall window - or on a row that is not selected yet; hold Ctrl or Shift to add to what is already picked, and drag past the top or bottom edge to keep the list moving."],
        ["better", "Dragging files out of Files now starts from a row that is already selected, so the two gestures never fight over the same press."],
        ["better", "Picking an image with the preview panel open says so: the panel shows a shimmering frame named after the file while the preview is being made, and the status bar carries the same line."],
      ],
    },
    {
      version: "0.148.0",
      date: "2026-09-23",
      title: "Tick a torrent off",
      changes: [
        ["new", "Torrents has a Mark column: a checkbox on every row for keeping track of which transfers you have already dealt with. A marked row is tinted green, the mark survives restarts, and the column sorts like any other so the unmarked ones can be brought together."],
        ["new", "Shift-click a mark to tick off every row between it and the last one you ticked."],
      ],
    },
    {
      version: "0.147.0",
      date: "2026-09-23",
      title: "One bad packet no longer kills the DHT",
      changes: [
        ["fix", "The torrent engine no longer gets stuck starting up. A single oversized UDP packet killed its peer discovery outright, and the engine then waited for a network service that would never answer again - which is why Torrents could sit on starting forever."],
        ["fix", "Peer discovery now survives a rejected packet instead of shutting down for the rest of the session, so it keeps finding peers on a busy or unreliable network."],
      ],
    },
    {
      version: "0.146.0",
      date: "2026-09-23",
      title: "The engine is allowed to finish starting",
      changes: [
        ["fix", "The torrent engine is no longer killed while it is still starting. It says nothing while it builds its session - bootstrapping the DHT, reading the saved torrents and resuming them - and was being treated as unresponsive after five seconds, then restarted into the same wall over and over."],
        ["fix", "The engine now reports that it is alive from the moment it starts, rather than only once its session is built, so a slow start is visible instead of looking like a hang."],
        ["better", "A start that genuinely never finishes is now reported as such, and given ninety seconds rather than five before it is given up on."],
      ],
    },
    {
      version: "0.145.0",
      date: "2026-09-23",
      title: "Why the torrent engine would not start",
      changes: [
        ["fix", "Opening Torrents no longer starts two engines at once. The second was spawned over the first while it was still coming up, and the two fought over the same DHT port until one died - which is what the engine failing immediately on open actually was."],
        ["fix", "A torrent engine left behind by a WinT that did not shut down cleanly, or by a previous development run, is now killed before a new one starts instead of holding the port it needs."],
        ["fix", "Stopping the engine now waits for it to actually exit before its replacement starts, so the new one can bind the ports the old one still held."],
        ["new", "The engine now writes its own diagnostics and any panic to the health log. Until now it had no logging at all, so an engine that died during start-up did so without leaving a reason anywhere."],
        ["better", "Set WINT_TORRENT_LOG to turn the engine log up or down without rebuilding."],
      ],
    },
    {
      version: "0.144.0",
      date: "2026-09-23",
      title: "The torrent engine recovers from a failed start",
      changes: [
        ["fix", "A torrent engine that died while starting up is now restarted. Until now only an engine that had already reported itself ready was ever recovered, so the one failure that can never fix itself was the one left alone."],
        ["fix", "The watchdog now supervises an engine that is down, not only one that is running, so an engine lost by any means is brought back instead of sitting stopped until Restart the engine was pressed."],
        ["fix", "A command that cannot be written to the engine now counts as a fault and triggers recovery, rather than only showing a message."],
        ["better", "Repeated failures now back off further each time, one second up to a minute, instead of retrying every five seconds forever."],
        ["better", "After eight failures in a row the engine stops restarting itself and says so, so a broken install no longer starts a process a minute for as long as WinT is open. Restart the engine arms it again."],
        ["better", "Once the engine has been answering for two minutes the count of recent failures is cleared, so a PC left awake for months never walks into that limit one ordinary crash at a time."],
      ],
    },
    {
      version: "0.143.1",
      date: "2026-09-23",
      title: "Files stops calling a folder empty before it has read it",
      changes: [
        ["fix", "Files no longer says there is nothing to filter while the folder is still being read - the filter row now says it is reading, and the type buttons appear as the folder lands."],
        ["better", "Filter by name has moved down to the filter row, next to the extension button, giving the address bar the width it was competing for."],
      ],
    },
    {
      version: "0.143.0",
      date: "2026-09-23",
      title: "Front-end faults reach the health log",
      changes: [
        ["new", "Errors thrown by any tool window are now written to the durable health log, with the window that threw them and the line they came from, instead of disappearing into a console nobody had open."],
        ["better", "A repeated fault is recorded once and then counted, so one failing redraw can no longer flood the log and push the rest of a session out of it."],
      ],
    },
    {
      version: "0.142.2",
      date: "2026-09-23",
      title: "Double click the corner icon to close",
      changes: [
        ["better", "Double clicking the icon in the upper left corner of a popped-out tool window closes it, the way it always has in Windows."],
        ["better", "Torrent files can now be dropped anywhere in the torrent window, while file choosing and magnet entry live in the top bar and the redundant speed footer is gone."],
        ["fix", "The force-start entry in the torrent right-click menu no longer draws a missing icon once every selected torrent is already force started."],
      ],
    },
    {
      version: "0.142.1",
      date: "2026-09-23",
      title: "Self-healing torrent engine",
      changes: [
        ["better", "The torrent engine now keeps retrying after repeated failures with a short backoff instead of giving up and waiting for a manual restart."],
        ["better", "Torrent engine starts, watchdog repairs, stderr and exit statuses are now kept in the durable health log for troubleshooting after an app restart."],
      ],
    },
    {
      version: "0.142.0",
      date: "2026-09-23",
      title: "Force-start a torrent",
      changes: [
        ["new", "Right-click a torrent to force start it beyond the configured download limit, or put it back under the normal queue later; the choice survives engine and app restarts."],
        ["new", "Torrent rows now support Ctrl-click and Shift-click multi-selection, with pause, resume, force-start and removal actions applying to the whole selection."],
      ],
    },
    {
      version: "0.141.0",
      date: "2026-09-23",
      title: "Torrent engine diagnostics",
      changes: [
        ["new", "Torrent engine warnings now include expandable troubleshooting details with process health, restart history, protocol errors and the engine's recent error output."],
        ["better", "WinT now bounds every message from the separate torrent process and has Windows enforce its memory ceiling, so a broken engine cannot exhaust the app through its pipes or memory use."],
        ["fix", "Torrent snapshots can no longer starve the engine heartbeat and cause the repeated watchdog restarts shown in the troubleshooting log."],
      ],
    },
    {
      version: "0.140.27",
      date: "2026-09-23",
      title: "Completed means completed",
      changes: [
        ["fix", "Sorting torrents by completion date now keeps unfinished torrents below every torrent with a real completion time."],
      ],
    },
    {
      version: "0.140.26",
      date: "2026-09-23",
      title: "One WinT again",
      changes: [
        ["fix", "Development and Store builds once again use the same WinT identity, storage, icon, single-instance handoff, and torrent registration instead of behaving like two competing apps."],
      ],
    },
    {
      version: "0.140.25",
      date: "2026-09-23",
      title: "The live Dev process carries its badge",
      changes: [
        ["fix", "WinT Dev now explicitly applies its embedded amber-badged icon to the running native window and notification-area icon, allowing the Docked Sidebar to read the Dev icon too."],
      ],
    },
    {
      version: "0.140.24",
      date: "2026-09-23",
      title: "Dev branding reaches the visible frame",
      changes: [
        ["fix", "WinT Dev now shows its name and amber-badged icon in WinT's custom title bar and explicitly assigns the icon to its native window, instead of changing only hidden package metadata."],
      ],
    },
    {
      version: "0.140.23",
      date: "2026-09-23",
      title: "Development looks like development",
      changes: [
        ["better", "Development builds are labelled WinT Dev and use a separate amber-badged icon, so they are easy to distinguish from the Store app in windows, the taskbar, and the notification area."],
      ],
    },
    {
      version: "0.140.22",
      date: "2026-09-23",
      title: "Development runs beside the Store app",
      changes: [
        ["better", "Development builds now use their own WinT Dev identity, keeping their windows, WebView storage, settings, browser profiles, and app data separate from the installed Store version."],
      ],
    },
    {
      version: "0.140.21",
      date: "2026-09-23",
      title: "Files selects before it opens",
      changes: [
        ["better", "A single click in Files now selects any file, folder, or zip; double-click or Enter opens it, Ctrl+A selects the visible folder contents, and clicking empty list space clears the selection."],
      ],
    },
    {
      version: "0.140.20",
      date: "2026-09-23",
      title: "Files remembers how you left it",
      buildChecksum: "e56ccb045d1639636f7273b98439f9ea2b7879a207263d51cea33b6f18c21087",
      changes: [
        ["better", "Files windows reopen at their latest size and restore thumbnails, the image preview panel, hidden files, sorting, columns, and pane widths."],
      ],
    },
    {
      version: "0.140.19",
      date: "2026-09-23",
      title: "Files open through Windows correctly",
      changes: [
        ["fix", "Opening an individual torrent file now uses its registered Windows app instead of passing the file to Explorer, which could report Access is denied."],
        ["fix", "Open in WinT Files now crosses the isolated-tool boundary through the main WinT shell."],
      ],
    },
    {
      version: "0.140.18",
      date: "2026-09-23",
      title: "Torrent files open where you need them",
      changes: [
        ["new", "Torrent folders can be opened explicitly in WinT Files, and individual files now have right-click actions to open, reveal, copy their path, or change download inclusion."],
        ["new", "A downloaded zip can be opened directly in WinT Files and navigated like a folder."],
      ],
    },
    {
      version: "0.140.17",
      date: "2026-09-23",
      title: "Reliable column reordering",
      changes: [
        ["fix", "Torrent columns now reorder with a pointer gesture instead of unsupported browser drag-and-drop, eliminating the blocked cursor."],
      ],
    },
    {
      version: "0.140.16",
      date: "2026-09-23",
      title: "Optional torrent details",
      changes: [
        ["new", "The Columns picker now offers Remaining, ETA, Uploaded, Ratio, and Known peers without adding them to the default layout."],
      ],
    },
    {
      version: "0.140.15",
      date: "2026-09-23",
      title: "Visible column drop positions",
      changes: [
        ["fix", "Dragging a torrent column now shows a full-height insertion marker and drops precisely before or after the indicated column."],
      ],
    },
    {
      version: "0.140.14",
      date: "2026-09-23",
      title: "Sortable, movable torrent columns",
      changes: [
        ["new", "Click a torrent column heading to sort ascending or descending, and drag headings to arrange the columns in any order."],
        ["better", "Torrent column order and sorting are remembered between sessions."],
        ["better", "The peer column is now labelled Connected, and an idle torrent says Finding peers, clarifying that tracker seed counts can be higher than current connections."],
      ],
    },
    {
      version: "0.140.13",
      date: "2026-09-23",
      title: "One check at a time",
      changes: [
        ["fix", "WinT now permits exactly one torrent file check at a time across the entire torrent engine, regardless of drive."],
        ["fix", "File-check disk throughput is no longer shown as network download speed in the lower-left totals."],
      ],
    },
    {
      version: "0.140.12",
      date: "2026-09-23",
      title: "Current torrent engine in development",
      changes: [
        ["fix", "Starting WinT in development now rebuilds its separate torrent engine first, preventing stale checking behavior from surviving an app rebuild."],
      ],
    },
    {
      version: "0.140.11",
      date: "2026-09-23",
      title: "Clearer peer status",
      changes: [
        ["better", "A torrent with no connected source now says Waiting for peers or Connecting to peers instead of claiming to be downloading."],
      ],
    },
    {
      version: "0.140.10",
      date: "2026-09-23",
      title: "Strict per-drive check queue",
      changes: [
        ["fix", "File checks on the same drive now always finish one torrent before starting the next, including when Windows stores the two paths in different formats."],
      ],
    },
    {
      version: "0.140.9",
      date: "2026-09-23",
      title: "Windows defaults opens correctly",
      changes: [
        ["fix", "The torrent default-app button now opens WinT's actual Windows Default apps page instead of an Explorer window."],
        ["better", "Torrent association settings now clearly say what WinT can register and what must be chosen in Windows."],
      ],
    },
    {
      version: "0.140.8",
      date: "2026-09-23",
      title: "Resizable torrent columns",
      changes: [
        ["new", "Torrent columns can now be resized by dragging their header dividers, and their widths are remembered."],
      ],
    },
    {
      version: "0.140.7",
      date: "2026-09-23",
      title: "Torrent columns",
      changes: [
        ["new", "The torrent list now shows when each download completed and has a Columns picker for choosing which fields stay visible."],
      ],
    },
    {
      version: "0.140.6",
      date: "2026-09-23",
      title: "One file check per disk",
      changes: [
        ["fix", "File checks on the same physical disk now visibly wait for one another instead of appearing to run together."],
      ],
    },
    {
      version: "0.140.5",
      date: "2026-09-23",
      title: "New torrents start cleanly",
      changes: [
        ["fix", "A newly added torrent no longer reports File state changed merely because its files have not been created yet."],
      ],
    },
    {
      version: "0.140.4",
      date: "2026-09-23",
      title: "File checks where they are needed",
      changes: [
        ["better", "A torrent whose file state changed now has its Check action directly on the affected row."],
      ],
    },
    {
      version: "0.140.3",
      date: "2026-09-23",
      title: "Quiet torrent restarts",
      changes: [
        ["better", "Torrents now trust their saved progress at startup instead of reading pieces from every download to validate it."],
        ["better", "Explicit file checks run one at a time on each physical drive, while checks on different drives can run together."],
      ],
    },
    {
      version: "0.140.2",
      date: "2026-09-23",
      title: "Projects scans only when asked",
      changes: [
        ["better", "Projects is now treated like any other tool: WinT does not restore or scan projects at startup, and starts that work only when you open Projects."],
        ["better", "The status bar no longer keeps project scan results or scan time on screen after the work has finished."],
      ],
    },
    {
      version: "0.140.1",
      date: "2026-09-23",
      title: "Compatibility and icon cleanup",
      changes: [
        ["fix", "The hearing icon is now included in the app instead of appearing as a missing symbol."],
        ["fix", "The Rust backend once again builds against the minimum supported Rust version."],
        ["better", "Rust lint checks now pass cleanly across the app, command-line tool, helper, tests and examples."],
      ],
    },
    {
      version: "0.140.0",
      date: "2026-09-23",
      title: "Torrents: click one anywhere and it opens here",
      changes: [
        ["new", "WinT can now be the app Windows opens torrents with. Opening the Torrents tool puts WinT on Windows' list of apps that handle .torrent files and magnet links, then asks once whether you want it to be the one that gets them. The Settings tab shows what has them today and lets you change it whenever - or take WinT back off the list."],
        ["new", "Double-click a .torrent in Files, or follow a magnet link in a browser, and WinT comes up on Torrents with it already added - whether WinT was running or not."],
        ["new", "Once you have opened Torrents, WinT asks whether it should be the app that gets them. Whichever answer you choose is remembered permanently; association changes remain available in Torrents settings."],
      ],
    },
    {
      version: "0.139.0",
      date: "2026-09-22",
      title: "Torrents: its own folder, its own panel, and a right-click",
      changes: [
        ["fix", "Every torrent now downloads into a folder of its own under wherever you told it to put things, instead of everything being tipped loose into that drive."],
        ["fix", "The contents of a torrent drew as a row of empty lines. Selecting a torrent now fills the list properly, however long it is."],
        ["fix", "The empty bar that sat above Transfers and Settings, saying nothing, is gone."],
        ["fix", "Resizing the window no longer walks the bottom of the tool off the screen. The lists fill the height they are given and scroll inside themselves."],
        ["better", "The contents of the selected torrent are now a panel beside the list rather than a strip beneath it, as tall as the list, with its own scroll."],
        ["better", "Sort the contents by name, size or how far along each file is, by clicking the column."],
        ["better", "In the contents, the tick box is only the tick box: clicking a name picks the row instead. Pick several with Ctrl or Shift and one tick box covers all of them, and double-click a file to open it."],
        ["new", "Right-click a torrent to open its folder, show it in Files, pause or resume it, or remove it - keeping the files, sending them to the Recycle Bin, or deleting them for good."],
        ["new", "A torrent whose files you have deleted now says so and stops seeding, rather than sitting there claiming to share what is no longer there."],
      ],
    },
    {
      version: "0.138.0",
      date: "2026-09-22",
      title: "Torrents, downloaded by something that cannot freeze WinT",
      changes: [
        ["new", "A Torrents tool. Paste a magnet link, drop a .torrent file or pick one, and it starts - with start, pause, remove, a per-file picker, a download folder, speed limits and a cap on how many run at once while the rest wait their turn."],
        ["new", "The torrent engine runs as its own program, not inside WinT. Nothing it does - contacting a tracker, checking hashes over a whole disk, talking to hundreds of peers - happens on the thread that draws the window, so a torrent that goes wrong cannot take the app down with it."],
        ["new", "If the engine ever stops answering, WinT says so and offers to restart it. Your torrents are remembered by the engine itself, so a restart picks up exactly where it left off and nothing is lost."],
        ["better", "Both lists are drawn only as far as you can see them, so a torrent with tens of thousands of files opens as fast as one with three. Past a few thousand files the list says how many it is showing rather than making you wait for all of them."],
      ],
    },
    {
      version: "0.137.0",
      date: "2026-09-22",
      title: "Windows that ended up nowhere come back",
      buildChecksum: "d54a1c8ae84cb24788d972d6280751d426b5e17a4fd3aab40b5f13ff76258aa1",
      changes: [
        ["fix", "WinT can no longer be shown onto a screen that is not there. Opening it from the tray icon, the sidebar, the shortcut or a second start now checks that the window really lands where you can see it, and moves it into view when it does not - the case where the sidebar worked, WinT said it was open, and the window was nowhere on any monitor."],
        ["new", "Restarting Explorer - from the Clean Shell & Cache Purger or with Ctrl+Alt+R - now finishes by pulling every stranded window back onto a screen, and says how many it moved."],
        ["better", "The Window Bounds Recalibrator also finds windows left with only a sliver on screen, not just the ones outside every monitor, and puts a rescued window in the middle of the nearest screen's work area rather than at a fixed spot on the primary one."],
      ],
    },
    {
      version: "0.136.2",
      date: "2026-09-22",
      title: "Sidebar shortcuts put everyday tools first",
      buildChecksum: "7a8b38b223b65eb55274f6ed1b0b248e786cb76176356f149ac1e37bf57434eb",
      changes: [
        ["better", "The Docked Sidebar settings give tool shortcuts the full page width, show everyday tools first, and keep the smaller converters and utilities in their own filter."],
        ["better", "Music player settings now sit below tool shortcuts, matching where the player appears on the sidebar."],
      ],
    },
    {
      version: "0.136.1",
      date: "2026-09-22",
      title: "Terminal splits keep their shell",
      changes: [
        ["fix", "A bare `wt split-pane` opened from a WinT terminal now inherits that terminal's shell instead of falling back to the default profile, which could unexpectedly open Command Prompt."],
      ],
    },
    {
      version: "0.136.0",
      date: "2026-09-22",
      title: "PC Detective checks a repo before auto mode",
      changes: [
        ["new", "PC Detective has a read-only repository preflight for production credentials and endpoints, destructive automation, install hooks, agent instruction traps, broad tool approvals and deployment paths."],
        ["better", "Repository checks never execute checkout code, skip generated dependencies and oversized or binary files, avoid symlinks, and redact possible secret values from evidence."],
        ["new", "Each scan gives a Stop, Review or Clear verdict with file-and-line evidence and practical boundaries for a safer first agent run."],
      ],
    },
    {
      version: "0.135.0",
      date: "2026-09-22",
      title: "Files is ready for everyday file work",
      changes: [
        ["new", "Files now selects many files and folders with Ctrl, Shift or Ctrl+A. Copy, cut, drag, delete and the right-click menu act on the whole selection."],
        ["new", "F2 renames a whole selection from one base name, numbers the results and preserves every file extension. The full batch is checked for collisions before anything moves."],
        ["new", "The path is an address bar: type or paste a local, drive or network path, or press Ctrl+L to jump into it."],
        ["new", "Arrow, Home, End, Page Up and Page Down keys move through the file list, with Shift extending the selection."],
        ["better", "Folders above 1,000 items render only the rows around the screen. Visible thumbnails are made first and the rest continue in the background, while opening a folder no longer peeks inside every child folder first."],
        ["better", "Files watches the open folder and refreshes after changes made by editors, terminals, downloads and other programs."],
        ["new", "File-list columns can be resized by dragging their dividers, remember their widths across windows, and reset with a double-click."],
        ["new", "Right-click the file-list header to show an optional Date created column. Creation times are only read while that column is visible, keeping the default listing path lean."],
        ["fix", "Background folder watching no longer flashes the list through its loading state. No-op notifications are ignored, and real changes appear only after the burst of disk activity settles."],
      ],
    },
    {
      version: "0.134.2",
      date: "2026-09-21",
      title: "Fix it here, do not go and do it",
      changes: [
        ["fix", "Verify called a working GitHub Copilot broken. Copilot ships as a .bat inside its VS Code extension, and Windows cannot start a batch file the way it starts a program - so the version check failed and the row reported a perfectly good install as a leftover shim."],
        ["better", "An agent that is installed and runs now just says so. It no longer carries a paragraph about sign-in being unconfirmable, which was a warning about nothing on a row that works."],
        ["new", "Every problem the model screen reports now comes with the button that fixes it: Install when it is missing, Reinstall when it is there but will not run, Sign in when it is signed out. After an install it re-checks itself and tells you where you stand."],
        ["fix", "The Install button failed immediately with an invalid-argument error: it was not telling the installer which window to report progress to."],
        ["better", "An install streams what it is doing into the row, rather than sitting on Installing for a silent minute."],
      ],
    },
    {
      version: "0.134.1",
      date: "2026-09-21",
      title: "A pinned profile opens that profile, even an old pin",
      changes: [
        ["fix", "Clicking a pinned browser profile while a different profile was open just brought that other profile forward. One browser window looks like any other from outside - same program, same process - so the pin found the window that was already up and showed it. A pin now only answers to a window that is the profile it stands for, and starts the browser when that profile has no window."],
        ["fix", "Pins made before profiles were understood work too, without being made again: what a pin stands for is enough to work the profile out when it is clicked."],
      ],
    },
    {
      version: "0.134.0",
      date: "2026-09-21",
      title: "Setting models up, not picking one",
      changes: [
        ["new", "Settings - Assistant is now about getting models working. Every coding agent, API model and local model is a switch you can turn on or off everywhere at once, with the action that would make it usable sitting next to it."],
        ["new", "API keys are added, checked and removed without leaving Settings. Verify makes one real call to the provider, so a key with a character missing is caught while you are still looking at the box rather than partway through your first question - and it tells a rejected key apart from a rate-limited account or a provider having a bad day."],
        ["new", "An agent that is not found has Detect and Install buttons. One that is found has Verify, which runs it rather than just looking for the file: a shim on PATH that cannot start is reported as broken rather than installed. Cursor Agent also reports whether it is signed in, and who as."],
        ["better", "When an agent is installed but sign-in cannot be confirmed, WinT says exactly that instead of guessing, and offers to open the agent in a terminal so you can go through its own sign-in."],
        ["better", "Turning a model off in Settings takes it out of the AI sidebar and PC Detective too, because what is switched off is remembered by the app rather than by one window."],
      ],
    },
    {
      version: "0.133.0",
      date: "2026-09-21",
      title: "One model list, everywhere",
      changes: [
        ["new", "Settings - Assistant now has the model setup screen: installed coding agents, models behind your own API keys, and models downloaded onto this PC, in one list with what is ready and what each one still needs. The agents are used exactly as before - WinT picks no model for them and passes none, so each keeps answering with whatever you configured it to use."],
        ["better", "What you choose there is what the AI sidebar, PC Detective and a workspace Agent panel all offer. The choice is kept by the app rather than by one window, so all three agree on it."],
        ["fix", "Choosing a local model in Settings had no effect on a workspace Agent panel, which always fell back to the smaller default. A workspace runs in its own webview and could not see the setting where it was stored, so it never read the choice at all."],
        ["better", "Adding an API key in the sidebar no longer needs a restart to be noticed elsewhere: the models that key unlocks appear in Settings and everywhere else straight away."],
      ],
    },
    {
      version: "0.132.0",
      date: "2026-09-21",
      title: "Active window tracking actually keeps tracking",
      changes: [
        ["fix", "Home could say active window tracking was on while the tool said it was paused, and neither was recording. Tracking was kept by whichever window happened to be drawing it, so the main window, the Settings page and a popped-out tool each had their own answer, and a popped-out tool could never record at all - its Tracking button was decoration."],
        ["new", "Tracking now belongs to WinT itself rather than to a window, the way Keep Awake and Input Stall Watch already did. It records from the moment you switch it on until you switch it off - tool closed, window minimised, popped out to another screen - and starts again with WinT if you left it on. There is one switch, and Home, Settings and the tool all show it."],
        ["better", "The history is kept by WinT instead of by the browser storage of one window, so it is the same history everywhere and survives the things that used to lose it. Ninety days are kept, and Forget history in the tool deletes the lot."],
        ["better", "The tool says what is happening in plain words - which application it is recording right now, or how long you have been idle - and the two switches for it are one. \"Always track\" is gone: tracking is either on or off, and on means on."],
      ],
    },
    {
      version: "0.131.2",
      date: "2026-09-21",
      title: "PC Detective starts, or says why it cannot",
      changes: [
        ["fix", "PC Detective could fail at the first step with \"could not start the agent: the directory name is invalid\", and never get as far as looking at anything. Windows was refusing to start a program in the audit folder - what happens when Local AppData is redirected to a network share or OneDrive, or the profile folder it points at has moved. The scan now falls back to a working directory that does work, so it runs anyway."],
        ["new", "When nowhere works, the failure comes with a setup guide and a Check and fix this PC button that does the repair itself - no agent needed, which is the point, because the agent is what will not start. It puts back the audit folder and the TEMP folder if something deleted them, then proves each one by starting a program in it, since a folder that exists is not the same as a folder Windows will accept. What it cannot safely fix on its own - Local AppData pointing off this PC - it reports rather than quietly changing, and it offers the scan again as soon as somewhere works."],
        ["better", "The guide names the four things worth checking, because this fault is the PC's and not the audit's: it is the same one that stops Claude Code or GitHub Copilot starting from an editor on that machine."],
      ],
    },
    {
      version: "0.131.1",
      date: "2026-09-21",
      title: "Pinned tray apps come back, not a blank frame",
      changes: [
        ["fix", "Clicking a pinned app that was sitting in the tray - Signal, and every app that hides there rather than closing - put an empty frame on screen. A second copy was being started, which handed over to the copy already running and left its own undrawn window behind. A pin now looks for the app's window first and puts it back the way clicking its tray icon does, and only starts the app when it has no window anywhere."],
      ],
    },
    {
      version: "0.131.0",
      date: "2026-09-21",
      title: "Browser profiles, and the sidebar stays put",
      changes: [
        ["fix", "A pinned browser profile opened that profile. Two profiles of the same browser could each be pinned, but clicking either one started whichever profile the browser opened last, because both pins came down to the same exe. A pin now remembers the profile it was made from, and \"New window\" on a profile's window opens that profile too. Edge, Chrome, Brave, Vivaldi and Opera, whichever channel they are and whether they were installed for everyone or just you."],
        ["better", "A browser profile's row and its pin are named after the profile - \"Gyxi - Microsoft Edge\" - so two profiles are no longer two rows with the same name."],
        ["fix", "An app closed to the tray came back where it was left. Its place was being pushed behind every open row each time the sidebar saved, so restoring it - Signal out of the tray, say - dropped it at the bottom instead of back under its divider."],
        ["better", "A window seen for the first time is placed at the end of the group above the first divider, not below every divider. Everything under a divider was put there deliberately, and a new window landing there looked like it belonged to that group."],
        ["better", "The place a window is given is remembered as soon as it opens, rather than only once something is dragged."],
      ],
    },
    {
      version: "0.130.0",
      date: "2026-09-21",
      title: "Dividers on the sidebar",
      buildChecksum: "ddd6b2241726f47856f2dcb36917f487712afe246e10af30f786edf43873af4f",
      changes: [
        ["new", "Right-click the sidebar and choose Create divider to drop a titled line into the rail, then drag it anywhere among the windows and pinned apps to group what belongs together - one divider per project when two are open at once. The whole row drags, its title included; the title is typed as the divider is created, and right-clicking it offers Rename and Remove. Where it sits and what it is called are remembered."],
      ],
    },
    {
      version: "0.129.0",
      date: "2026-09-21",
      title: "Restart Explorer from anywhere",
      changes: [
        ["new", "Ctrl+Alt+R restarts Explorer and purges the icon and thumbnail caches from anywhere, without WinT having to be in front. It asks first, and answers itself after three seconds so one press is enough - press Esc or click Cancel within those three seconds to stop it."],
        ["fix", "The docked sidebar now takes its screen edge back when Explorer restarts or crashes. Until now the reserved space was lost with the old shell and never asked for again, so maximized windows ran underneath the rail until the sidebar was undocked and docked by hand."],
        ["fix", "A sidebar set to hide the real taskbar hides it again after a shell restart, instead of leaving the taskbar back on top of the rail."],
      ],
    },
    {
      version: "0.128.1",
      date: "2026-09-21",
      title: "Store apps can be pinned too",
      changes: [
        ["better", "Recent files now sit at the bottom of a window's right-click menu instead of the top. Minimize, Maximize, Close and Pin are in the same place for every app, rather than starting wherever that app's history happens to end."],
        ["fix", "Store apps can be pinned. Notepad, Outlook, WhatsApp and the like never write an app ID on their windows - the shell reads it off the package instead - so Pin to sidebar was greyed out for them and the rail had no way to start them again. It now asks the package when the window says nothing, which also gives those apps their New window entry and their recent files."],
      ],
    },
    {
      version: "0.128.0",
      date: "2026-09-21",
      title: "Pinned apps stay on the rail",
      changes: [
        ["new", "Right-clicking an app on the sidebar now offers Pin to sidebar. A pinned app keeps its place on the rail after its last window closes, drawn dimmed, and a click starts it again - so the apps you reach for every day are always in the same spot, whether they are running or not."],
        ["new", "A pinned app that is not running has a right-click menu of its own: start it, or unpin it."],
        ["better", "Pinned rows can be dragged into place alongside open windows, and a pin holds the spot its app's window had, so an app does not move when it starts or closes."],
      ],
    },
    {
      version: "0.127.3",
      date: "2026-09-21",
      title: "WinT in its own tray, and a close that closes",
      changes: [
        ["fix", "WinT now really does appear among the tray apps on the sidebar while it waits in the notification area, and clicking it brings the window back. It was left out whenever a tool was open, which is most of the time: with a tool docked into the main window, WinT could no longer find that window to ask whether it was hidden."],
        ["new", "Right-clicking a tray icon on the sidebar now offers Force close beside Close it, and the Startup and tray tool has it on every running row. Close asks the program's windows to close, and a tray app is exactly the kind of program that ignores being asked - sitting in the notification area with its window closed is the whole point - so Close often reported success and changed nothing. Force close ends the processes instead. Anything unsaved is lost, so it asks once first."],
        ["better", "WinT's own row says what it is doing: the health log now records whether the sidebar drew WinT among the tray's apps and why, so a missing row can be traced instead of guessed at."],
      ],
    },
    {
      version: "0.127.2",
      date: "2026-09-21",
      title: "Store apps open properly from the sidebar tray",
      changes: [
        ["fix", "Clicking Microsoft Defender, or any other Store app, in the sidebar tray no longer puts a black rectangle on screen. Windows starts these apps in the background at sign-in and leaves them asleep with a window that has never been drawn, so showing that window showed an empty frame. The sidebar now opens an app that is not already on screen the way the Start menu opens it, and the app puts up its own window."],
      ],
    },
    {
      version: "0.127.1",
      date: "2026-09-21",
      title: "A clock on the rail",
      changes: [
        ["new", "The sidebar now carries the time and the date at its foot, where the taskbar's clock is. Both are on out of the box and each can be turned off on its own from the Docked Sidebar page."],
        ["new", "The time and the date share one line whenever the rail is wide enough for both, and stack when it is not - measured against your own width, text size and icon size rather than a fixed number."],
        ["new", "Clicking the date opens a calendar beside the rail: the month, today marked, any month you page to, and the full time and date above it."],
        ["new", "Clicking the time gives the seconds, the ISO week number and this machine's time zone, copies the time, the date or an ISO 8601 stamp, and opens Windows' own Date and time or Region pages."],
        ["better", "The clock is written the way Windows writes it here - 24 hours, zero padded. Seconds are off by default and can be switched on from the clock's own menu or the Docked Sidebar page."],
      ],
    },
    {
      version: "0.126.0",
      date: "2026-09-21",
      title: "A terminal window says where it is",
      changes: [
        ["new", "A terminal window is now titled after the folder its shell is actually in and which shell that is - \"suprnova - PowerShell 7\" - and it follows along as you cd. Several shells open at once are finally tellable apart in the sidebar, the taskbar and Alt-Tab, instead of all reading as the folder they happened to start in."],
        ["better", "The folder above the terminal, and each tab in a split, name the current folder too, with the full path on hover."],
      ],
    },
    {
      version: "0.125.1",
      date: "2026-09-21",
      title: "Tool windows keep their own icon",
      changes: [
        ["fix", "Popped-out tool windows show their own icon in the taskbar and Alt-Tab on every machine, not just the one WinT was built on - installed copies used to fall back to the plain WinT icon for everything."],
      ],
    },
    {
      version: "0.125.0",
      date: "2026-09-21",
      title: "Start anything from search",
      changes: [
        ["new", "Global search can now start any application installed on this machine - desktop programs and Store apps alike. Switch it on under Settings > General > Find installed applications in search; it is off until you do."],
        ["better", "The application list is read in the background and kept across restarts, so the first keystroke after launch already matches. WinT re-reads it at startup and when you open search, so something you installed a minute ago is there."],
        ["better", "Each application shows its own Windows icon. The icons arrive behind the names, a batch at a time, and are kept once read - so the list is readable immediately and never waits on a picture."],
      ],
    },
    {
      version: "0.124.0",
      date: "2026-09-21",
      title: "A terminal anywhere",
      changes: [
        ["new", "New terminal window is now a command of its own: it opens a fresh shell in your home folder, in its own window, with no docked panel and without pulling the WinT window forward. Bind it system-wide under Settings > Hotkeys and you have a terminal from anywhere in Windows, whatever you happen to be doing. It is also in the command palette."],
      ],
    },
    {
      version: "0.123.4",
      date: "2026-09-21",
      title: "WinT in its own tray",
      changes: [
        ["fix", "Send WinT to the notification area and it now shows up among the tray apps on the sidebar, like every other program that hides there - and clicking it brings the window back. The rail left its own program out entirely, so the one app that could not be reached from it was WinT itself."],
      ],
    },
    {
      version: "0.123.3",
      date: "2026-09-21",
      title: "The right window when a tray icon is clicked",
      changes: [
        ["fix", "Clicking a tray icon on the sidebar now opens the window you meant. Steam, and any program that puts its window in a helper process it starts, kept a hidden window of its own called Untitled that looked real enough to be brought forward - so a click showed an empty frame instead of Steam. The rail now weighs every window the program and the processes it started have, and picks the one named after the app and carrying a taskbar button, rather than the first that looked plausible."],
      ],
    },
    {
      version: "0.123.2",
      date: "2026-09-21",
      title: "Ask PC Detective your own question",
      changes: [
        ["new", "PC Detective has a Custom scan. Instead of picking one of the fixed areas, write what you want looked into in your own words — a program you do not recognise, what is filling the C: drive, why the fan spins up when nothing is running — and the agent works out which commands answer it. It runs them read-only, shows you every one, and asks you back if the question needs narrowing. Everything else is unchanged: findings come with their evidence and a reversible fix, and nothing on the PC changes until you approve it."],
      ],
    },
    {
      version: "0.123.1",
      date: "2026-09-21",
      title: "Security Sweep is now PC Detective",
      changes: [
        ["better", "Security Sweep is now called PC Detective. The old name was too narrow for what the tool does: it does not just scan for threats, it works out where anything on this PC came from and explains it, from what starts with Windows to what is behind a freeze or a noisy event log. Searching for the old name still finds it, and so do inspector, investigate, detective and diagnose."],
      ],
    },
    {
      version: "0.123.0",
      date: "2026-09-20",
      title: "Right-clicking a tray icon no longer kills the rail",
      buildChecksum: "7dc50acd078709b35294fa54e956ded38b86df56a9fbeca8a99e5742bb11d4b0",
      changes: [
        ["fix", "Right-clicking an icon in the sidebar tray could freeze the whole app, leaving Windows to grey the window out with nothing to do but end it. The click opened the icon own menu and then carried on up to the rail menu behind it, so two menus were built at once. An open menu holds a lock inside Tauri until it closes, and building the second one needs that same lock, on the very thread the first is running on - so neither ever finished. A right-click is now answered once, by the nearest menu, and stops there."],
        ["fix", "Every menu on the rail now takes the same one flag while it is up, so no two can overlap however they were opened. The window list menu took no flag at all, and the rail own menu took a different one from the rest."],
        ["fix", "A menu that fails while it is being built now releases that flag instead of leaving the rail thinking a menu is still open."],
      ],
    },
    {
      version: "0.122.3",
      date: "2026-09-20",
      title: "A freeze writes down where the thread is",
      changes: [
        ["new", "A window that has been frozen for more than five seconds now has its stack read the way a debugger reads it - the thread is stopped, walked, and let go - and the frames are written into the log. When a freeze has no work in flight and no call open, that is the only thing left that can name the cause."],
        ["better", "The rail own window handle is written beside the handle of whatever owns the open menu, so the two can be told apart."],
      ],
    },
    {
      version: "0.122.2",
      date: "2026-09-20",
      title: "Telling a wedged window from an open menu",
      changes: [
        ["better", "The freeze check now asks Windows what the drawing thread is actually doing, and writes it down: whether a menu is open, which window owns it, what has the mouse, and whether Windows considers the window hung - the same judgement behind the grey frame it paints over a dead app."],
        ["fix", "An open menu no longer reads as a freeze. A menu runs a message loop of its own, so the check went unanswered for as long as the menu was up and reported it as a window that had stopped, whether or not anything was wrong."],
      ],
    },
    {
      version: "0.122.1",
      date: "2026-09-20",
      title: "A freeze names the call it is sitting in",
      changes: [
        ["better", "A frozen window is now written down the moment it has been frozen for a second and a half, rather than once the check gives up ten seconds later. A freeze ended straight away used to leave no line at all, which is the kind most worth having one for."],
        ["better", "Every call the app makes into the shell and waits on is now named while it is open, along with whether the thread that draws the window is the one waiting. A freeze with no work in flight can now say what it is sitting in instead of leaving it to be guessed at."],
      ],
    },
    {
      version: "0.122.0",
      date: "2026-09-20",
      title: "The rail no longer freezes when a menu opens",
      changes: [
        ["fix", "Opening a menu on the sidebar - most often by right-clicking a tray icon - could freeze the whole window for good, leaving Windows to draw the grey frame and nothing to do but end it. Telling the shell where the bar sits is a call that waits for Explorer to answer, and it was being made from the thread drawing the window, at the one moment that thread cannot answer Explorer back. Neither side moved again. The rail now makes no such call while a menu is open, and does what the shell asked for once the menu closes."],
        ["better", "Telling the shell the bar has moved no longer holds up the window at all: nothing is read back, so it is sent from somewhere else, and a drag now sends one message instead of one per frame."],
      ],
    },
    {
      version: "0.121.5",
      date: "2026-09-20",
      title: "A freeze now says where it stopped",
      changes: [
        ["better", "A window that stops answering is reported every five seconds for as long as it stays stopped, instead of once. A freeze the app never came back from used to leave a single line, so there was no telling a few slow seconds from one that had to be killed."],
        ["better", "Each of those lines now carries the last thing the front end said it was doing. A deadlock has no work in flight to point at - the thread is stopped, not busy - so the step the window had reached is what names it."],
        ["new", "The sidebar writes that step down around the parts a freeze can happen inside: opening a tray icon menu, closing it, and opening a tool from it."],
      ],
    },
    {
      version: "0.121.4",
      date: "2026-09-20",
      title: "Showing a tray app shows the app",
      changes: [
        ["fix", "Showing a program from the sidebar tray now brings up the program, not one of the hidden windows it keeps beside it. Steam and most apps written before Windows 10 hold several windows that are titled after the app and carry a caption they never draw — a broadcast sink, an overlay host, an IPC window — and one of those could win, which is where the tiny empty window came from. A window now also has to be a size somebody could have been looking at."],
        ["better", "When the window the rail noted has gone by the time you click, it looks again for the same program rather than starting it a second time, and picks the one on the taskbar over one that is hidden."],
      ],
    },
    {
      version: "0.121.3",
      date: "2026-09-20",
      title: "The sidebar's tray menu stops wedging the rail",
      changes: [
        ["fix", "Right-clicking a tray icon on the sidebar and choosing Startup and tray no longer leaves the rail unresponsive. The menu now holds back the timers that reread the tray underneath it — one of which rebuilt the row the menu was anchored to — and the tool's window is opened after the menu closes rather than while it still has the thread."],
        ["fix", "The same wait now applies to Sound Device Switcher and the network menu's tools, which opened their windows from inside an open menu too."],
      ],
    },
    {
      version: "0.121.2",
      date: "2026-09-20",
      title: "Show native tray",
      changes: [
        ["better", "The sidebar's Tray icons button is now called Show native tray, which is what it does: it opens Windows' own hidden-icons flyout. The rail has a tray of its own now, and two things called the same would not say which one a click reaches."],
      ],
    },
    {
      version: "0.121.1",
      date: "2026-09-20",
      title: "The volume knows where the sound goes",
      changes: [
        ["better", "The sidebar's volume menu opens the Sound Device Switcher, which is the half of the volume Windows' own slider does not cover: it sets the default playback or recording device for all three roles at once and can test it. It sits above Sound settings, which is still there for everything else."],
      ],
    },
    {
      version: "0.121.0",
      date: "2026-09-20",
      title: "Volume, battery and language on the rail",
      changes: [
        ["new", "The sidebar's tray now carries the three readings Windows keeps beside the network: the volume, the battery and the keyboard language. The volume icon shows the level and whether it is muted, the battery is drawn at the charge Windows reports and says how long is left, and the language is written as the three letters the tray writes. A machine with no battery does not get a battery tile."],
        ["new", "Clicking the volume opens mute and the usual steps, and rolling the wheel over it changes the level five points a notch, as the tray's own icon does. Clicking the language lists every keyboard layout loaded and switches the window in front to the one you pick. The battery opens what Windows has to say about power and battery saver."],
        ["better", "Each of the three can be turned off on its own from the Docked Sidebar page, alongside the slots already there."],
      ],
    },
    {
      version: "0.120.0",
      date: "2026-09-20",
      title: "It records why it froze",
      changes: [
        ["fix", "A crash that could happen at any time, and was likeliest when the app was busiest. Reading a file icon released a COM apartment it had not taken - the thread was already in one, put there by another read - so often enough COM was torn down underneath work that was still using it, and the process went down with it. Every place that enters an apartment now leaves only what it entered."],
        ["new", "App health, a new tool in Windows tools: what WinT itself was doing when it stopped answering. A watchdog asks the thread that draws the window to answer every second and writes down any moment it does not, along with everything that was in flight at the time; every slow call and every panic is recorded the same way. It is kept in a small log file you can read, filter and send on."],
        ["better", "The sidebar asks for far less. The open connections and the networks in range are read when the menu that shows them opens, not three times a minute for a list nobody is looking at, and nothing refreshes underneath an open menu. What the rail reads at startup is spread out instead of fired in one tick, which is what was putting seconds of work in front of the first paint."],
      ],
    },
    {
      version: "0.119.0",
      date: "2026-09-20",
      title: "Close it, uninstall it, or ask an agent why it starts",
      changes: [
        ["new", "Security Sweep has a new area, Why these start. It hands the agent the startup and tray lists WinT has already read, so instead of rediscovering them it explains each one: what it is, who signed it, why it starts, and whether it earns its place. The tray icons WinT cannot account for are chased to the service, scheduled task or parent that really starts them, and every fix it proposes is reversible."],
        ["new", "Every row in Startup and tray now has Close and Uninstall next to its switch, each asking once before it acts. Close asks the program windows to close; a tray app with no window to ask is ended outright, and the message says which happened. Uninstall starts the program own uninstaller and steps back."],
        ["new", "Right-clicking an icon in the sidebar tray offers Show it, Close it, and a way through to Startup and tray."],
        ["fix", "Tray icons in the sidebar and in Startup and tray now show the program real icon. Both asked the shell for a thumbnail, which for a program is refused by design - an exe has an icon, not a thumbnail - so anything without a window of its own came back blank."],
        ["fix", "The sidebar tray shows every icon when closed, not the first few. The chevron names them rather than revealing more of them, which is what it was always meant to do."],
        ["better", "The lists in Startup and tray are laid out as rows that keep their shape in a narrow window, instead of a table whose columns collapsed to one word per line when the tool was popped out."],
        ["better", "Turning a startup entry on or off shows on its row at once, with a spinner while the write is in flight, rather than waiting for the next read."],
        ["better", "A startup entry is named by what Windows calls it, so the Logitech one reads as Logitech Download Assistant rather than Windows host process, and a path holding an environment variable is filled in before it is used."],
      ],
    },
    {
      version: "0.118.0",
      date: "2026-09-20",
      title: "Startup and tray, and a tray on the sidebar",
      changes: [
        ["new", "A new tool, Startup and tray: everything that starts with Windows, from the registry and both Startup folders, each with a switch that turns it off the way Task Manager does - Windows own approval flag, so nothing is deleted and turning it back on is one click."],
        ["new", "The same tool lists the notification area and traces every icon back to what starts it, so the way to stop something coming back is on the row itself. An icon nothing in Startup explains says so - it is a service, a scheduled task, or you opened it."],
        ["new", "The docked sidebar carries its own tray: the network first, then the icons of the running apps Windows has a tray icon for. It reads the tray Windows itself records, shows the ones it promotes onto the taskbar, and a chevron opens the rest into a named list."],
        ["new", "The network icon opens the Wi-Fi: the networks in range with their signal, one click to join a saved one, Disconnect, and a way through to Windows own list for a network that needs its password. Under it are the open connections, busiest first, and shortcuts to the network tools."],
        ["better", "Clicking a tray app with no window to show now starts it again instead of doing nothing, which is how a single-instance app - Greenshot, NordVPN - is asked to show itself."],
      ],
    },
    {
      version: "0.117.0",
      date: "2026-09-20",
      title: "The sidebar carries the tray and the network",
      changes: [
        ["new", "The docked sidebar shows the network it is on - the Wi-Fi name and signal, or the wired adapter - and clicking it lists every connection open right now, busiest first. Clicking a connection jumps to the app behind it."],
        ["new", "Under it sits the notification area: the running apps Windows has a tray icon for, with their own icons. The ones Windows keeps on the taskbar show straight away and a chevron reveals the rest, the way the real tray opens. Clicking one brings its window back; an app with no window to show is listed but greyed."],
        ["better", "Both are buttons like any other, so either can be turned off from Docked Sidebar in Windows tools."],
        ["fix", "A menu opened from the sidebar no longer sinks behind the bar after a few seconds. The bar was re-claiming the top of the z-order every time the shell told it to reposition, which put it over its own menu."],
      ],
    },
    {
      version: "0.116.0",
      date: "2026-09-19",
      title: "Files can rename, copy, move and drag",
      changes: [
        ["new", "Files renames in place: press F2 or pick Rename from the right-click menu, Enter keeps the new name and Escape leaves it alone."],
        ["new", "Cut, Copy and Paste in Files (Ctrl+X, Ctrl+C, Ctrl+V) use the Windows clipboard, so files move freely between Files and Windows Explorer."],
        ["new", "Right-click an empty part of the list for New folder (Ctrl+Shift+N), Paste, a shell or Refresh."],
        ["new", "Drag files out of Files onto another Files window, Windows Explorer or the desktop, and drop files onto a folder row, the tree or the path bar to move them there - another drive copies instead."],
        ["better", "The right-click menu in Files is grouped, and shows the shortcut for each action."],
      ],
    },
    {
      version: "0.115.1",
      date: "2026-09-18",
      title: "Dialogs show over open tools",
      buildChecksum: "92afff0223ba0ce3a9e94bfb345421d12ad727a9366f05a8dd486bbb051ed7ea",
      changes: [
        ["fix", "The close confirmation, and every other confirmation, now shows while a tool is open - the tool steps aside until you answer and comes straight back."],
      ],
    },
    {
      version: "0.115.0",
      date: "2026-09-18",
      title: "Closing asks first, and a Window & tray page",
      buildChecksum: "ee85f9cc6132420e846a176ad42732e3ee352938228115e535f082dc263ef08a",
      changes: [
        ["new", "Closing WinT asks first and lists what closes with it - pop-out windows, terminal sessions, the Docked Sidebar and windows Focus mode hid - with Yes, close, Minimize to tray or Cancel."],
        ["new", "\"Don't show this again\" in that dialog remembers your choice; change it any time under Settings - When you close WinT."],
        ["new", "Always minimize to tray: minimizing puts WinT in the notification area instead of on the taskbar."],
        ["new", "Use the standard Windows title bar: the normal Windows title bar replaces WinT's own top bar, and Settings moves to the status bar."],
        ["better", "Startup, tray, closing and window-frame settings have their own Window & tray page in Settings."],
      ],
    },
    {
      version: "0.114.3",
      date: "2026-09-18",
      title: "A tidier Docked Sidebar page",
      changes: [
        ["better", "The Docked Sidebar settings are grouped into cards - Docking, On the bar, Tool shortcuts and Appearance - with a proper left/right edge switch and aligned sliders."],
      ],
    },
    {
      version: "0.114.2",
      date: "2026-09-18",
      title: "Back goes back to where you were",
      changes: [
        ["better", "The mouse's Back button now returns to wherever you came from - Home, a tool or another project - instead of always to the overview."],
        ["new", "A project's details now have a Workspace button, like its card and table row."],
        ["new", "The command palette can open a project in the Git tool."],
        ["better", "The Back button on a project's details returns to where you came from, just like the mouse's Back button."],
        ["fix", "In Files, Back with no earlier folder to return to now leaves Files for the previous screen instead of doing nothing."],
      ],
    },
    {
      version: "0.114.1",
      date: "2026-09-18",
      title: "Disk Space Usage shows what it could not find",
      changes: [
        ["new", "A scanned drive now shows an Unaccounted block for space that is in use but that the scan could not see, such as the pagefile, shadow copies and protected folders, so the diagram adds up to what the drive really uses."],
        ["fix", "Disk Space Usage shows drive paths the ordinary way, like D:\\Photos, and Show in Files opens the folder you picked instead of a path Files could not use."],
      ],
    },
    {
      version: "0.114.0",
      date: "2026-09-18",
      title: "Tool shortcuts on the sidebar",
      changes: [
        ["new", "The Docked Sidebar page can add a shortcut to any WinT tool. The shortcuts sit in their own section near the bottom of the sidebar, above the tray icons and the bar controls, and each one opens its tool in a window of its own."],
      ],
    },
    {
      version: "0.114.0",
      date: "2026-09-18",
      title: "Show in Files from Disk Space Usage",
      changes: [
        ["new", "Right-click any area in Disk Space Usage and choose Show in Files to open that folder - or the folder a file sits in - in its own Files window."],
      ],
    },
    {
      version: "0.113.3",
      date: "2026-09-18",
      title: "Sidebar rows drag upward",
      changes: [
        ["fix", "Dragging a sidebar row upward now carries it past as many rows as you like, instead of letting go after one step."],
      ],
    },
    {
      version: "0.113.2",
      date: "2026-09-18",
      title: "Disk Space Usage fills the window",
      changes: [
        ["fix", "Disk Space Usage's diagram now fills the whole window instead of a short strip at the top, so the smaller folders get room for their names."],
      ],
    },
    {
      version: "0.113.1",
      date: "2026-09-18",
      title: "Usage tracking on Home",
      changes: [
        ["new", "Home's Running in the background list has a Usage tracking switch, so you can see at a glance whether WinT shares which screens you use - anonymously, never your projects - and flip it either way."],
      ],
    },
    {
      version: "0.113.0",
      date: "2026-09-18",
      title: "Choose how WinT starts with Windows",
      changes: [
        ["new", "Switching on Start WinT with Windows now asks how it should open at sign-in: in the tray, minimized to the taskbar, or on screen. A Change link under the setting lets you pick again later."],
      ],
    },
    {
      version: "0.112.3",
      date: "2026-09-18",
      title: "Focus mode windows come back with their taskbar button",
      changes: [
        ["fix", "Windows Focus mode brings back get their taskbar button back. Before, a window could return to the screen with no button, so it still looked hidden."],
      ],
    },
    {
      version: "0.112.2",
      date: "2026-09-18",
      title: "Focus mode can't lose a window",
      changes: [
        ["fix", "Focus mode writes each window down before hiding it, so a WinT that crashes or is closed mid-way still brings every one of them back on its next start."],
        ["new", "Windows that match your Focus mode rules but were left hidden anyway show up in the tool marked \"Left hidden\", each with a Show button, and there is a new Hidden filter. Every hidden window can also be shown again on its own."],
      ],
    },
    {
      version: "0.112.1",
      date: "2026-09-18",
      title: "Focus mode never waits on a hung app",
      changes: [
        ["fix", "Focus mode no longer freezes WinT when one of the windows it hides or brings back belongs to an app that has stopped responding. The hung window catches up once its app recovers."],
      ],
    },
    {
      version: "0.112.0",
      date: "2026-09-18",
      title: "Focus mode",
      changes: [
        ["new", "Focus mode is a new tool. One press, a system-wide shortcut (Ctrl+Alt+H, changeable under Hotkeys) or its button on the sidebar hides the programs and title words you pick. They are hidden completely - gone from the taskbar, Alt+Tab and the sidebar - and the next press brings them all back."],
        ["new", "Rules are built from a list of every window open now and the ones seen lately: one click hides a program, another picks a word from a window's title. Each window shows whether your rules would hide it."],
        ["new", "Windows Focus mode hid always come back: when WinT closes, and on the next start if WinT was killed while they were hidden."],
      ],
    },
    {
      version: "0.111.1",
      date: "2026-09-18",
      title: "Mouse back leaves a tool",
      changes: [
        ["fix", "The mouse's back button now leaves a tool wherever the pointer is. It used to work only over the tool's header and did nothing over the tool itself. In Files it still goes to the previous folder."],
      ],
    },
    {
      version: "0.111.0",
      date: "2026-09-18",
      title: "Event log health in Security Sweep",
      changes: [
        ["new", "Security Sweep has an Event log health scan. The agent reads the last 7 days of warnings and errors in the System and Application logs, sets apart the ones every Windows PC logs as normal, and reports the real problems (failing disks, hardware errors, crashes that keep coming back, failed updates, failed sign-ins) with a fix for each."],
      ],
    },
    {
      version: "0.110.4",
      date: "2026-09-18",
      title: "Minimized windows at full strength",
      buildChecksum: "d95cf71ad404412d99b947129fa6addcef23c127eef410424eb2adc2fb423b93",
      changes: [
        ["better", "Minimized windows on the sidebar are no longer dimmed - they look the same as every other window."],
      ],
    },
    {
      version: "0.110.3",
      date: "2026-09-18",
      title: "Show taskbar button that works",
      changes: [
        ["fix", "The sidebar's Show taskbar / Hide taskbar button now reads the taskbar's real state. A taskbar that was already set to auto-hide no longer shows up as Hide taskbar and ignores the click. Show taskbar brings it back, and undocking still puts it back the way you had it."],
      ],
    },
    {
      version: "0.110.2",
      date: "2026-09-18",
      title: "Dock settings in the sidebar menu",
      changes: [
        ["new", "Dock settings sits at the top of the sidebar's right-click menu and opens the Docked Sidebar page."],
        ["better", "The suggested apps menu opens straight away: the list and its icons are read ahead of time and kept up to date in the background."],
        ["fix", "An app Windows counts twice - Paint.NET and paintdotnet, Command Prompt and cmd - is suggested once, under the name the Start menu uses."],
      ],
    },
    {
      version: "0.110.1",
      date: "2026-09-18",
      title: "A terminal button in the sidebar",
      changes: [
        ["new", "The sidebar has a WinT terminal button near the top: one click opens a shell in your home folder in its own WinT terminal window."],
      ],
    },
    {
      version: "0.110.0",
      date: "2026-09-18",
      title: "Suggested apps in the sidebar",
      changes: [
        ["new", "Right-click the sidebar anywhere but a window for a menu of apps you probably want to open next, with their icons, ranked by how often and how recently you start them. Apps that already have a window open are left out."],
      ],
    },
    {
      version: "0.109.1",
      date: "2026-09-18",
      title: "A bigger app icon",
      changes: [
        ["better", "The WinT icon now fills its whole square - on the taskbar, in the Start menu, in the window title and in the app itself - instead of sitting small inside a wide transparent border."],
      ],
    },
    {
      version: "0.109.0",
      date: "2026-09-18",
      title: "Right-click and dock-at-start for the sidebar",
      changes: [
        ["new", "Right-click a window on the sidebar for the taskbar's menu: start a new copy of the app (a new VS Code window, say), minimize, restore or maximize it, or close it - or every window of that app at once."],
        ["new", "The same menu lists the app's recent files and folders, the ones its taskbar jump list shows, and opens them in that app. VS Code, Cursor and the other VS Code editors list their recent folders and workspaces."],
        ["new", "Dock when WinT starts: a new setting, on the Docked Sidebar page and in Settings, that docks the sidebar every time WinT starts, on the edge and at the width you last used."],
      ],
    },
    {
      version: "0.108.0",
      date: "2026-09-18",
      title: "A leaner sidebar",
      changes: [
        ["new", "A Windows button on the sidebar opens the Windows Start menu."],
        ["better", "Clicking WinT at the top of the sidebar opens Search, so the separate Search button is gone. WinT itself can now be turned off on the Docked Sidebar page too."],
        ["better", "The Overview button is gone from the sidebar."],
      ],
    },
    {
      version: "0.107.1",
      date: "2026-09-18",
      title: "Tray icons from the sidebar",
      changes: [
        ["new", "A Tray icons button on the sidebar opens the notification area's Show hidden icons flyout, so the tray is in reach while the taskbar is hidden. It can be turned off on the Docked Sidebar page."],
      ],
    },
    {
      version: "0.107.0",
      date: "2026-09-18",
      title: "Sidebar you can arrange",
      changes: [
        ["new", "Drag windows up and down the sidebar to put them in the order you like. The order is remembered, so windows reopened later, even after a restart, go back to their places. Each Edge profile keeps a place of its own."],
        ["new", "A Show taskbar / Hide taskbar button on the sidebar, next to Undock, and a matching setting on the Docked Sidebar page for whether docking hides the Windows taskbar."],
        ["fix", "Docking and undocking from the Docked Sidebar page takes one press. It used to report the old state, so the page only caught up on the second press."],
        ["fix", "The sidebar's Overview button, and bringing WinT back from the notification area, work while a tool is open. Before, WinT could not find its own window then."],
      ],
    },
    {
      version: "0.106.0",
      date: "2026-09-18",
      title: "Start with Windows",
      changes: [
        ["new", "Settings has a Start WinT with Windows switch. When it is on, WinT opens as you sign in and waits in the notification area instead of putting a window in front of you. Click its icon to bring it up."],
        ["new", "If Windows has WinT's startup turned off in Settings > Apps > Startup, or your organization decides it, the switch says so instead of pretending to work."],
      ],
    },
    {
      version: "0.105.1",
      date: "2026-09-18",
      title: "What runs in the background",
      changes: [
        ["new", "Home now shows what WinT is doing in the background: whether clipboard history is recording, whether active windows are being tracked, whether Input Stall Watch is watching, and whether Keep Awake is holding. Each one says plainly if it is on or off, and a click opens its tool."],
        ["new", "When nothing is recording, Home says so: WinT is not recording any information right now."],
        ["new", "Each one has its own switch there. Clipboard history can now be paused: while it is, nothing you copy reaches WinT, and it stays paused after a restart. Stop all recording turns off everything that keeps information in one click."],
      ],
    },
    {
      version: "0.105.0",
      date: "2026-09-17",
      title: "Docked sidebar",
      changes: [
        ["new", "A sidebar you can dock to the left or right edge of the screen. Windows reserves the room for it, so maximizing a window now stops at the sidebar instead of disappearing behind it."],
        ["new", "Docking the sidebar sets the real taskbar to auto-hide, and undocking puts it back the way you had it."],
        ["new", "The sidebar lists every open window with its own icon and title, like the taskbar: the active one is marked, click one to switch to it, click the active one to minimize it. Store apps show their own icon, not a generic one."],
        ["new", "Drag the sidebar's inner edge to make it wider or narrower. While you drag, a badge shows the new width, and it is applied when you let go."],
        ["new", "Every sidebar button shows its text to the right of its icon."],
        ["new", "Choose which buttons the sidebar shows, and set its text and icon size, from the Docked Sidebar page. Changes appear on the bar straight away."],
        ["new", "The WinT mark at the top of the sidebar opens the Start menu."],
        ["fix", "The sidebar's Overview button brings the WinT window to the front, even when it is already open behind other windows."],
        ["fix", "The width slider on the Docked Sidebar page resizes the docked bar, and the page and the bar stay in step whichever one you change it from."],
        ["fix", "Undocking always brings the taskbar back. If WinT closed without undocking, for example after a crash, the taskbar is un-hidden the next time it starts."],
        ["new", "The sidebar carries buttons for the overview, search and clipboard history, and can be flipped to the other edge or undocked from the bar itself."],
      ],
    },
    {
      version: "0.104.1",
      date: "2026-09-17",
      title: "Installer fix",
      buildChecksum: "59496b42032751be539a16944aa72c68d45bc39d2cc62721f99554e0ef9c73e4",
      changes: [
        ["fix", "The MSI installer builds again: the wint command-line tool was being packed into it twice."],
      ],
    },
    {
      version: "0.104.0",
      date: "2026-09-17",
      title: "Diagnose stalls",
      changes: [
        ["new", "Security Sweep can now diagnose stalls. Pick Diagnose stalls, and the agent gets every freeze Input Stall Watch caught, with the driver time, CPU, paging and busy processes around each one. It looks for what they have in common and checks drivers, the System log, power settings, USB power saving and input hooks to find the cause, then reports each cause as a finding that lists which stalls it explains and gives a fix."],
        ["new", "A stall audit keeps tracking: stalls caught while it is open go to the agent with your next step, so it can tell whether a fix helped or a new cause appeared."],
        ["new", "The Diagnose stalls card shows how many stalls there are to diagnose, and whether Input Stall Watch is still watching."],
      ],
    },
    {
      version: "0.103.0",
      date: "2026-09-17",
      title: "Home",
      changes: [
        ["new", "WinT now opens on Home, a front page for the whole PC. Needs attention shows what is worth a look right now: a drive over 90% full, open Security Sweep findings, freezes caught by Input Stall Watch, processes left running after a terminal closed, Keep Awake holding, active hosts overrides, a wint command missing from PATH, and projects with unsaved work or dev servers running. Each card has buttons that take you to the tool that can deal with it."],
        ["new", "What's watched lets you choose which of those Home checks. Dismiss a card and it stays hidden until what it says changes."],
        ["new", "Home only checks when you open it or press Refresh. It never scans in the background, and the status bar shows each check as it runs."],
        ["new", "Home also has Favorites (your pinned tools and starred projects), Jump back in (the tools you opened most recently, and how long ago), a few tools you have never opened, and your most recently active projects."],
        ["new", "Customize Home: drag sections to reorder them, make each one full or half width, or hide it. Sections turns whole blocks on and off."],
        ["better", "The project overview is now the Projects tool. Find it in search, pin it to the status bar, or open it from Home. Pop it out into a window of its own like any other tool. Its cards, table, filters and Rescan work as before, and opening a project from anywhere goes there."],
      ],
    },
    {
      version: "0.102.0",
      date: "2026-09-16",
      title: "Input Stall Watch",
      changes: [
        ["new", "Input Stall Watch, in the Windows tools, catches the moments the mouse pointer or the whole PC freezes. Start it once and it keeps watching with the tool closed, and it starts again with WinT until you stop it."],
        ["new", "Each stall caught gets a diagnosis from what the machine was doing at that second: a driver holding a CPU, every core busy, Windows paging to disk, or a PC that kept running while only the pointer stopped, which points at the mouse, its receiver or its USB port. The seconds around it show driver time, CPU, hard page faults, memory and the busiest processes."],
        ["new", "It just happened diagnoses the last 15 seconds when you felt a stutter, and Check the System log lists the warnings and errors Windows logged within two minutes of a stall. A live strip shows how late the system is each second, and you set how long a freeze has to last to count."],
      ],
    },
    {
      version: "0.101.0",
      date: "2026-09-16",
      title: "Security Sweep",
      changes: [
        ["new", "Security Sweep, in the Windows tools, has a coding agent you already have installed sweep this PC: Claude Code, Codex, Gemini, GitHub Copilot or Cursor Agent. You choose the agent, its rights for the whole audit (one Windows prompt if you pick Administrator), and which areas it looks at: autostart, running processes, browser extensions, installed software, remote access, Defender, WMI and the Security log."],
        ["new", "The Activity list on the left shows every command the agent runs, why it ran it, what came back, and the full output when you open a row. Anything the agent writes along the way, a remark or a question, appears between the commands in the order it was said. Filter it to the scan, origin traces, deeper questions, fixes or one finding, and export it."],
        ["new", "Findings on the right are sorted by risk. Open one to see the verdict, the evidence, and the exact commands of the recommended fix, including how to undo it. Apply this fix has the agent run exactly those commands and check that they worked."],
        ["new", "Trace where this came from has the agent rebuild how a finding arrived: the download, what ran, what wrote the file, and what else appeared at the same time, drawn as a timeline with a conclusion."],
        ["new", "Go deeper on any finding with a suggested question or your own. The box along the bottom answers the agent's questions or sends it in any direction, even after it has finished. Every step continues the same agent conversation, so it never loses what it has learned."],
        ["new", "Mark a finding as expected and later scans leave it out. Export report saves everything as Markdown next to the log."],
        ["fix", "Clicking the Alpha or Beta badge while a tool is open now opens its explanation in a small window of its own, anchored under the badge, instead of behind the tool."],
        ["fix", "A tool opened in the main window now shows how finished it is, the same Alpha or Beta badge its own window and every other tool header already had."],
        ["new", "Every audit is kept. Past audits are listed with their date, agent, rights and open findings, and History reopens one exactly as it ended. Acting on an old audit first warns that it starts a new agent without the old one’s context, which may cost more and miss details, and says how old the audit is."],
      ],
    },
    {
      version: "0.100.0",
      date: "2026-09-16",
      title: "Administrator terminals",
      changes: [
        ["new", "The new-terminal menu has an As administrator row with a button for each shell. Pick one, Windows asks for permission, and that shell opens in its own window with a red Admin badge in the title bar. Splitting that window gives you another administrator shell."],
        ["better", "In a popped-out terminal, click the shell badge in the title bar to restart it with a different shell. Before, only right-clicking the title did this."],
        ["new", "Administrator terminals can't dock back into WinT. They run in a separate elevated copy of WinT, so a program running without admin rights can't type into an admin shell. Closing the window closes that copy."],
      ],
    },
    {
      version: "0.99.2",
      date: "2026-09-10",
      title: "Back lands on the folder you came from",
      changes: [
        ["better", "After you open a folder and press Back (or Up), Files selects that folder in the list and scrolls it into view. A resized window still lands in the right place, because it follows the folder rather than a pixel scroll position."],
      ],
    },
    {
      version: "0.99.1",
      date: "2026-09-10",
      title: "Delete from the file row",
      changes: [
        ["new", "Hover a file or folder in the list and a small delete button appears on the row. It asks the same Recycle Bin / delete-for-good question as before. Inside a zip there is still no delete."],
      ],
    },
    {
      version: "0.99.0",
      date: "2026-09-10",
      title: "Open another Files window from the toolbar or a right-click",
      changes: [
        ["new", "A New window button sits in the Files toolbar. It opens another Files window on the folder you are in, and leaves this one alone - Pop out still moves the tool out."],
        ["new", "Right-click any folder (or zip) and choose Open in new window. The new window starts on that folder."],
      ],
    },
    {
      version: "0.98.1",
      date: "2026-09-10",
      title: "Preview no longer jumps the file list",
      changes: [
        ["fix", "Clicking a picture to fill the preview pane no longer scrolls the file list back to the top. That was especially bad inside a zip, where unpacking the preview took long enough to make the jump obvious."],
      ],
    },
    {
      version: "0.98.0",
      date: "2026-09-10",
      title: "Zip files open like folders",
      changes: [
        ["new", "A zip archive opens like any other folder: click it, walk the tree, filter by type, open files. Files inside are unpacked to a temp folder when you open or preview them."],
        ["better", "Inside a zip there is no delete, no shell and no bookmark - the archive is read-only. Delete still works on the zip file itself from the folder that holds it."],
      ],
    },
    {
      version: "0.97.0",
      date: "2026-09-10",
      title: "Files makes its own picture when Windows has none",
      changes: [
        ["better", "When Windows has no thumbnail ready yet, Files reads the image itself and draws a preview - a PNG or JPEG no longer sits blank with \"Windows has no preview\"."],
        ["better", "The folder-tree and preview dividers can be dragged almost to the edge. Only a thin strip is kept so the browse list never disappears."],
        ["fix", "The lock that appeared next to read-only files is gone. It was only saying the Windows read-only bit was set, and it was noise in the name column."],
      ],
    },
    {
      version: "0.96.0",
      date: "2026-09-10",
      title: "Files splitters stay where you put them",
      changes: [
        ["new", "Drag the divider beside the folder tree, or beside the preview, to set how wide each one is. The browse list takes whatever space is left, and both widths are remembered the next time you open Files."],
      ],
    },
    {
      version: "0.95.0",
      date: "2026-09-10",
      title: "Files remembers the folder, and opens as many windows as you need",
      changes: [
        ["better", "Files opens back in the folder you last looked at, instead of starting on This PC every time. The place is shared by every Files window and survives a restart."],
        ["new", "Pop out on Files always opens another window. You can keep several Files windows open at once, each on its own folder, and still open Files inside WinT while they are out."],
      ],
    },
    {
      version: "0.94.0",
      date: "2026-09-10",
      title: "Files gets pictures, and a way to throw things out",
      changes: [
        ["new", "The mouse's back and forward buttons walk the folders you have been through, the way they do everywhere else in Windows."],
        ["new", "A thumbnails switch turns every image row into a real picture - the same one Explorer shows, out of the same cache - on rows twice the usual height. Files with no picture keep their type icon."],
        ["new", "A preview switch opens a panel beside the list. Click any picture and it is there, whole and unclipped, with its name, size and date under it."],
        ["new", "Delete asks first, and gives you both answers: Move to Recycle Bin, which Windows can undo, or Delete for good, which it cannot. Right-click anything, or press Delete on a row. A bookmark pointing at a folder you delete goes with it."],
      ],
    },
    {
      version: "0.93.0",
      date: "2026-09-10",
      title: "Files opens on This PC, and keeps your folders",
      changes: [
        ["fix", "Folders with nothing inside them drew as tall empty blocks in the Files tree, pushing the rest of the list down the screen. They are ordinary rows again."],
        ["new", "Files opens on This PC - every drive, with how full each one is and how much is free - instead of dropping you in your home folder. This PC is also the first step of the path, so it is one click back from anywhere."],
        ["new", "Bookmarks sit under the tree, with Desktop and Downloads already there. Press + to keep the folder you are in, or right-click any folder to add or remove it. The list is shared by every Files window and survives a restart."],
      ],
    },
    {
      version: "0.92.0",
      date: "2026-09-09",
      title: "Files: a folder browser that filters by type in one click",
      changes: [
        ["new", "Files is a plain folder browser: your own folders and every drive in a tree on the left, one folder listed on the right. Only real folders - no Quick Access, no Libraries, nothing that is not a path you can point at."],
        ["new", "Every folder arrives with its own type filter. Chips across the top say what is actually in there - Images 42, Code 118, Archives 3 - and clicking one narrows the list. \"By extension\" opens every extension the folder holds, with counts, so you can pick .png and .svg and nothing else."],
        ["new", "Sort by name, type, size or date by clicking the column, with folders always kept first. Back, Forward, Up, a clickable path and a name filter sit in one row above the list."],
        ["new", "Hidden and system items stay out of the way behind one toggle, and right-clicking anything offers Open, Show in Windows Explorer, a shell in that folder, or its path on the clipboard."],
      ],
    },
    {
      version: "0.91.0",
      date: "2026-09-08",
      title: "Keep Awake can hold the hours you keep",
      buildChecksum: "20857c08543ed1e2f15fab267fdf98ca2613ca2c9c8d1a09be977adb1861c0d0",
      changes: [
        ["new", "Keep Awake can hold the machine by itself between two times on the days you pick - 09:00 to 16:00 on weekdays out of the box. WinT takes the hold when the window opens and lets it go when it closes, week after week, without the tool being open. Release one by hand and it stays released until the next window, so it never fights you."],
        ["new", "The same hours are editable from Settings, under General, for when you do not want to open the tool to change them. Both read and write the one schedule, and it is remembered across restarts."],
      ],
    },
    {
      version: "0.90.1",
      date: "2026-09-08",
      title: "Back out of a tool and the project you left is gone",
      changes: [
        ["fix", "Opening a tool from a project - Git, say - and then coming back left the old project view lying on screen, unreachable and ignoring every click. The project view is now cleared the moment you leave it, so Back returns you to the overview."],
      ],
    },
    {
      version: "0.90.0",
      date: "2026-09-08",
      title: "Keep Awake holds the machine, and your presence",
      changes: [
        ["new", "Keep Awake can nudge the pointer a single pixel and back every minute or two, so chat apps and the lock screen stop deciding you have wandered off. Keeping the machine awake never touched the idle clock they read; this does. It stays quiet while you are actually typing, and the hero line counts the nudges it sent."],
        ["better", "A hold now belongs to WinT rather than to the Keep Awake page. Switch to another tool, or close the tool window entirely, and the hold, its auto-release timer and the hold log all carry on - reopening the tool shows exactly what is still running."],
      ],
    },
    {
      version: "0.89.2",
      date: "2026-09-06",
      title: "A workspace closes when you close it",
      changes: [
        ["fix", "Closing a workspace window now closes it on the click, instead of standing there while its terminals were shut down and its browser panel put away. That tidying up carries on behind the window once it is gone, and whatever the workspace left running is still reported in WinT's own window."],
      ],
    },
    {
      version: "0.89.1",
      date: "2026-09-06",
      title: "Closing a workspace closes it",
      buildChecksum: "2fc7dd42a97f6b007fdea449fa73d6effff8ad7d24d69fb1864cc1db67d21c28",
      changes: [
        ["fix", "Closing a workspace window while a page was open in the browser panel took two clicks: the first only put the browser away. One click now closes the window."],
      ],
    },
    {
      version: "0.89.0",
      date: "2026-09-06",
      title: "Save & upload shows only what you can do",
      changes: [
        ["better", "Save & upload now sits at the top of the left column, above the file list, instead of at the bottom of it. If you had moved it somewhere yourself, it stays where you put it."],
        ["better", "Save & upload never scrolls any more. The list of versions saved but not uploaded is shown in full and the panel takes exactly the height it needs, instead of collapsing the list into a scrollbar."],
        ["new", "WinT now checks the remote in the background for work waiting from your team, says how much is waiting, and only then offers Get. With nothing to get, the button stays away."],
        ["better", "With nothing changed there is nothing to save, so the box asking what you changed and the Save button are hidden rather than sitting there doing nothing."],
        ["better", "Upload only appears when you have saved versions that are not on the remote yet, or you are in a folder that has never been uploaded at all."],
        ["better", "\"Work on this separately\" now says \"Work on this in another folder\", which is what it actually does."],
      ],
    },
    {
      version: "0.88.9",
      date: "2026-09-06",
      title: "The model picker fits the panel",
      changes: [
        ["fix", "The model chooser above the agent's first message now stacks its label over the dropdown, so in a narrow panel the heading no longer collapses to one word per line with the dropdown sitting on top of it."],
      ],
    },
    {
      version: "0.88.8",
      date: "2026-09-06",
      title: "Closing the window closes WinT",
      changes: [
        ["fix", "Closing the main window now quits WinT for real. The hidden Search and Clipboard windows kept the app running with nothing on screen, so the global shortcuts still opened Search but picking anything from it did nothing, and no tray item, jump list entry or command line could bring the window back."],
      ],
    },
    {
      version: "0.88.7",
      date: "2026-09-05",
      title: "Escape closes clipboard history",
      buildChecksum: "9da026d63ed908eaa42e520d4e745cf7f2bd8a73008bd89827fff92d2db1499d",
      changes: [
        ["fix", "Escape now closes the clipboard picker even when one of its history rows has keyboard focus."],
      ],
    },
    {
      version: "0.88.6",
      date: "2026-09-05",
      title: "Click a clip to paste it",
      changes: [
        ["fix", "Clicking an item in the clipboard picker now returns to the original application and pastes it there, matching Enter."],
      ],
    },
    {
      version: "0.88.5",
      date: "2026-09-05",
      title: "Full clipboard history comes to the front",
      changes: [
        ["fix", "Open full history from the clipboard picker now restores and focuses the main WinT window before opening the Clipboard History tool."],
      ],
    },
    {
      version: "0.88.4",
      date: "2026-09-05",
      title: "Clipboard picker stays open through focus handoff",
      changes: [
        ["fix", "The clipboard picker no longer closes itself during the brief native-window-to-keyboard focus transition after its shortcut opens it."],
      ],
    },
    {
      version: "0.88.3",
      date: "2026-09-05",
      title: "Keyboard focus reaches the clipboard picker",
      changes: [
        ["fix", "Clipboard History opened by its system-wide shortcut now transfers keyboard focus into the picker, so arrows, repeated shortcut presses, Escape, and Enter work."],
      ],
    },
    {
      version: "0.88.2",
      date: "2026-09-05",
      title: "Pick with focus, paste at the original cursor",
      changes: [
        ["better", "The clipboard picker keeps keyboard focus for arrow-key navigation, then Enter returns to the window and cursor that opened it and pastes the selected entry there."],
      ],
    },
    {
      version: "0.88.1",
      date: "2026-09-05",
      title: "A separate shortcut for the full clipboard tool",
      changes: [
        ["better", "Hotkey settings now offer a separate, unbound action for opening the full Clipboard History tool, independently of the compact clipboard picker."],
      ],
    },
    {
      version: "0.88.0",
      date: "2026-09-05",
      title: "Clipboard history at the shortcut",
      changes: [
        ["better", "The Clipboard History shortcut now opens a compact picker instead of navigating away to the full tool."],
        ["new", "Pressing the Clipboard History shortcut again while its picker is open selects the next saved item."],
      ],
    },
    {
      version: "0.87.0",
      date: "2026-09-05",
      title: "GitHub workflows in every workspace",
      changes: [
        ["new", "The Save & upload panel now shows every GitHub Actions workflow in the repository, including the latest result for each one."],
        ["new", "Workflows that support manual runs now have a Run button beside their status."],
      ],
    },
    {
      version: "0.86.2",
      date: "2026-09-05",
      title: "Copy and redirect an agent",
      changes: [
        ["fix", "Text in a workspace agent conversation can now be selected and copied, including answers, code, and other transcript output."],
        ["new", "Every code block in a workspace agent answer now has its own Copy button, with confirmation when the code reaches the clipboard."],
        ["better", "Sending another message while any workspace agent, including Codex, is working now interrupts the current turn and delivers the new message immediately instead of holding it in a queue."],
      ],
    },
    {
      version: "0.86.1",
      date: "2026-09-05",
      title: "Usage sits above the box, not in the conversation",
      changes: [
        ["better", "How much of your five-hour and weekly usage is spent now shows as a small bar above the question box, with the percentage and when each window comes back. It is rewritten in place as the numbers move."],
        ["fix", "The warning about being near the five-hour limit no longer drops into the conversation as a new message on turn after turn."],
      ],
    },
    {
      version: "0.86.0",
      date: "2026-09-05",
      title: "See the page at phone width",
      changes: [
        ["new", "The browser panel can now draw the page at a laptop, tablet or phone width. The buttons sit at the end of the address bar, and they narrow the page inside the panel - the splitters stay exactly where you put them, so the terminal and the file tree do not have to shrink for a look at a narrow layout."],
        ["better", "The site really is that narrow, not scaled down: the browser is genuinely resized, so media queries and responsive layouts behave as they would on the device. The width you picked is remembered per project."],
      ],
    },
    {
      version: "0.85.0",
      date: "2026-09-05",
      title: "Keep typing while the agent works",
      changes: [
        ["new", "You can now write the next message to a workspace agent while it is still working. Enter no longer does nothing: the message is queued in the conversation, shown where it will land, and sent the instant the running turn finishes - so a follow-up you thought of halfway through does not wait for you to notice the agent stopped."],
        ["better", "A queued message can be taken back out with the cross on it, which puts the text back in the box. Pressing Stop does the same for everything still waiting, and a turn that ends in an error hands the queue back rather than firing it at a CLI that just failed."],
      ],
    },
    {
      version: "0.84.0",
      date: "2026-09-05",
      title: "Each workspace browses as itself",
      changes: [
        ["new", "The browser panel now keeps its own cookies, logins and site storage per workspace. Signing in to a site in one project no longer signs you in everywhere, and two projects can be signed in as two different accounts at once. Sign-ins survive closing the panel and quitting the app - but the first open after this update starts fresh, so expect to sign in once more per workspace."],
        ["fix", "Opening a workspace that is already open focuses that window instead of failing. Once its browser panel was open the window stopped being recognised as open at all, so the second attempt tried to build it again and reported an error."],
      ],
    },
    {
      version: "0.83.0",
      date: "2026-09-05",
      title: "The workspace offers to free a port that was taken",
      changes: [
        ["new", "A dev server that cannot have the port it asked for - Vite, Next, and the 'Using alternative port' line - now gets an offer in the corner of the workspace: free that port and start the command again. It names what is holding the port and which process it kills."],
        ["new", "The offer carries a 'Don't show this again' box for anyone who would rather deal with taken ports themselves."],
      ],
    },
    {
      version: "0.82.3",
      date: "2026-09-05",
      title: "Agent steps fold, and edits show what they changed",
      changes: [
        ["fix", "A long run of agent steps folds down to the three most recent again, behind an 'and 7 more' line that opens the rest. Thinking between two tools was quietly breaking the run apart, so ten steps were drawn as ten unfolded lines."],
        ["new", "A step that edits or writes a file shows the first three changed lines under it, added and removed, and opens the whole change in place."],
        ["new", "Thinking the CLI counts but will not send the text of keeps its own line among the steps, with the number of tokens it took, instead of vanishing."],
      ],
    },
    {
      version: "0.82.2",
      date: "2026-09-05",
      title: "Model downloads resume where they stopped",
      changes: [
        ["new", "A model download that is cancelled or interrupted keeps the megabytes it already fetched, and starting it again continues from that point instead of from zero. The model list shows how much is kept, offers Resume, and can discard it."],
        ["better", "Downloads report the exact megabytes transferred, the percentage, the current speed and the time remaining, updated several times a second — a multi-gigabyte model no longer sits on the same rounded figure for minutes."],
        ["better", "Shell downloads show their current speed alongside the megabytes transferred, and resume the same way."],
        ["fix", "Deleting a model also removes any partial download left on disk, so cancelled downloads cannot quietly hold gigabytes."],
      ],
    },
    {
      version: "0.82.1",
      date: "2026-09-05",
      title: "Local Qwen fits on a smaller machine",
      changes: [
        ["new", "The Qwen workspace agent now offers Qwen2.5-Coder 7B as its default local model: a verified 4.7 GB download recommended for machines with 8 GB of memory, while the stronger 30B model remains available."],
        ["better", "Settings › Models shows downloaded models by their friendly names and gives each one an explicit Delete action with confirmation."],
        ["fix", "Deleting a downloaded model clears it from every saved assistant conversation that selected it, so an old chat cannot remain pointed at a file that no longer exists."],
      ],
    },
    {
      version: "0.82.0",
      date: "2026-09-04",
      title: "Local Qwen can work through a project safely",
      changes: [
        ["new", "The Qwen workspace agent can inspect project files, make permission-scoped edits, and run declared checks through a repeated tool loop grounded in the open project."],
        ["better", "Qwen starts investigating immediately instead of loading the large local model once just to create a plan before it can read a file."],
        ["better", "Project writes stay below the open root, replace files atomically, reject files over 1 MB, and block repository metadata, dependency trees, build output, environment files, and private-key formats."],
        ["better", "Only declared npm scripts or fixed Cargo test, check, clippy, and build commands can be used to verify Qwen's changes."],
      ],
    },
    {
      version: "0.81.3",
      date: "2026-09-04",
      title: "A Cursor conversation reads in the order it happened",
      buildChecksum: "24a51f0e9d5f30537dec46c78b63ae6c02d1d03de0c96eea653be2f0e0a4b34c",
      changes: [
        ["fix", "Cursor's answers and its steps are back in the order they happened. Everything it said was folded into the first bubble of the turn and every step piled up underneath, because nothing closed the answer when a tool started - so a turn that read a file, said something, then read another one came out as one paragraph with a stack of tools below it."],
        ["fix", "Two things Cursor said one after the other are two paragraphs again, not one sentence running into the next."],
        ["new", "Cursor's thinking is shown while it thinks, dimmed and clamped to a few lines like every other agent's. It was streaming all along and being thrown away."],
        ["better", "The raw stream view names what it did with each of Cursor's lines instead of marking every one of them \"not rendered\", and its token-by-token lines collapse into one counted row the way Claude's do."],
      ],
    },
    {
      version: "0.81.2",
      date: "2026-09-04",
      title: "A workspace window stops building the panel it replaced",
      changes: [
        ["better", "Opening a workspace no longer sets up the old single-conversation Claude panel behind the one that replaced it. It could not be shown any more, but every window still built it, hung a second full-screen overlay off the page and listened to the same conversation twice - so every line the CLI said was read and thrown away a second time."],
      ],
    },
    {
      version: "0.81.1",
      date: "2026-09-04",
      title: "The lists in a workspace's chat stay where you can see them",
      changes: [
        ["fix", "The earlier-conversations list, the permission menu and the new-conversation picker no longer vanish behind the browser panel. They opened wider than the panel they belong to, and the browser is drawn by Windows on top of the window, so whatever crossed it was simply not there. They now open inside the panel: never wider than it, and never taller than the room under the bar - a long list scrolls instead."],
        ["better", "Opening one of those lists no longer blanks the page in the browser panel while it is up."],
      ],
    },
    {
      version: "0.81.0",
      date: "2026-09-04",
      title: "Clipboard history that was already there when you opened it",
      changes: [
        ["new", "Clipboard History now records every copy from the moment WinT starts, not only while the tool happens to be open. Windows tells WinT when the clipboard changes and the app keeps the history itself, so opening the tool shows what you copied an hour ago instead of an empty list."],
        ["better", "Windows no longer asks for permission to see what you copy, and the tool no longer re-reads the clipboard every 1.2 seconds while it is open."],
        ["better", "The history survives a restart, is written next to WinT's other data rather than inside browser storage, and keeps images copied from screenshot tools as well as from browsers."],
        ["new", "Forget unpinned clears the history in one click, twice to confirm, and leaves everything pinned where it is."],
      ],
    },
    {
      version: "0.80.1",
      date: "2026-09-04",
      title: "The terminal you open is one you can type into",
      changes: [
        ["fix", "Opening a conversation in a terminal now hands it the keyboard. It was opening as something to look at: the cursor blinked, nothing you typed reached it, and approving a command — the one thing that window exists for — took a click first to work out."],
        ["fix", "The terminal now resizes with the window instead of staying at whatever size it happened to open at, so a resized window no longer leaves the text drawn against the wrong width."],
        ["fix", "Opening a terminal from a second conversation no longer silently shows you the first conversation's session. The one that was open is closed and the one you asked for opens."],
        ["better", "Quitting the CLI in the terminal now returns you to the chat by itself, rather than leaving a dead screen with a close button on it."],
        ["fix", "The header names which agent the terminal is running and how to get back, and no longer mislays its own layout."],
      ],
    },
    {
      version: "0.80.0",
      date: "2026-09-04",
      title: "A conversation decides how much it may do",
      changes: [
        ["new", "Conversations now run in automatic mode, where the agent judges each tool on its own merits, rather than the old mode that accepted file edits and refused everything else. A command, a fetch, a script - the things that used to come back refused with nothing said - now mostly just run."],
        ["new", "A shield button on the title line sets how much that one conversation may do without asking: automatic, edits only, plan only, or refuse anything unapproved. It is per conversation, because a tab reading the code and a tab changing it are not owed the same trust, and it is remembered. A conversation held to anything but automatic marks the button."],
        ["better", "A refused tool now says which mode refused it, so the line points at the thing you can change rather than only at the terminal."],
      ],
    },
    {
      version: "0.79.4",
      date: "2026-09-04",
      title: "A silent minute now says what it is spending",
      changes: [
        ["new", "A long think is no longer a blank wait. Claude sends its thinking with the words withheld - only a running token count is real - so the waiting line now carries that count: \"Thinking… 1,350 thinking tokens · 41s\". A minute being spent and a minute wasted finally look different."],
        ["new", "Every turn opens with the model that answered and the permission mode it ran under, so what the answers below are worth is not something you have to remember."],
        ["new", "A usage limit that is no longer allowing work says so in the conversation instead of only killing the turn."],
        ["better", "A finished step is summed up in its own terms - \"34 lines\", \"36 files\", \"4 matches\" - taken from what the tool reported, rather than the first line of whatever it happened to print."],
        ["fix", "A step no longer crushes its own name to make room for its outcome. \"Read\" was being shortened to \"R…\" so the first line of the file could be shown; the name and its argument now keep the room and the outcome gives way first."],
        ["better", "The raw stream view now tells a line the panel deliberately passes over from one nothing matched at all. Only the second kind is highlighted and counted, so the count means what it says."],
      ],
    },
    {
      version: "0.79.3",
      date: "2026-09-04",
      title: "The raw stream, when the panel cannot explain itself",
      changes: [
        ["new", "A debug button on the conversation's title line opens the raw stream underneath it: every line the CLI sent, stamped with how far into the turn it arrived, and marked with what the panel made of it. Lines nothing renders are highlighted, runs of tokens are folded into one row that counts itself, and Copy puts the lot on the clipboard. When the panel goes quiet and you cannot tell whether the agent is working or wedged, this is the answer - a gap in the times is real silence, and untagged lines are the panel failing to draw what did arrive."],
        ["fix", "Installing an agent now shows npm's output as it runs and notices by itself when it has finished, instead of printing nothing and waiting for you to press \"Check again\". None of the install's progress was reaching the panel: those events name the window they came from and nothing finer, and the panel was looking for a conversation id in them that was never there."],
      ],
    },
    {
      version: "0.79.2",
      date: "2026-09-04",
      title: "The same buttons on a card and on a table row",
      changes: [
        ["better", "A project row in the table now offers Workspace, Code and Terminal - the same three the card offers - so switching between the overview and the table never moves a button or takes one away."],
        ["better", "Run and Pull are off the table row. Running a project or pulling it is something you do once you are looking at it, so both live on the project view (Run is also in the command palette)."],
      ],
    },
    {
      version: "0.79.1",
      date: "2026-09-04",
      title: "Save & upload says which folder you are working in",
      changes: [
        ["better", "Save & upload now opens with \"Working on the main folder\" (or master), or \"Working on a separate folder\" with the folder's name on the line underneath. The branch name used to be the headline, which only told you something if you already knew what a branch was."],
      ],
    },
    {
      version: "0.79.0",
      date: "2026-09-04",
      title: "Save & upload shows what is waiting, and can branch or join",
      changes: [
        ["new", "Save & upload lists everything you have saved but not uploaded yet, newest first, with when you saved it. The panel grows to fit the list up to two fifths of the column and the list scrolls after that, so a long queue never squeezes the file list out."],
        ["new", "On the shared branch there is now a button to carry on somewhere of your own, with a name suggested for you, so a change is not saved straight onto main by accident."],
        ["new", "Anywhere else, one button joins everything you saved into the shared branch and uploads it."],
        ["better", "When that cannot be done you are told why in plain words inside the panel - work still unsaved, the same lines changed on both sides, or the team's rules not letting you upload to the shared branch yourself - and a join that fails puts you back where you were with nothing changed."],
      ],
    },
    {
      version: "0.78.2",
      date: "2026-09-04",
      title: "The history list is no longer behind the browser",
      changes: [
        ["fix", "A workspace's earlier-conversations list, and the picker for starting a new one, are visible again when they open across the browser panel. The browser is drawn by Windows on top of the window, so a list reaching into it was simply not there; the page now steps the browser aside while such a list is open and puts it straight back."],
        ["better", "The browser only gets out of the way when the list would actually cross it, so a chat panel wide enough to hold its own list no longer blanks the page you were looking at."],
      ],
    },
    {
      version: "0.78.1",
      date: "2026-09-04",
      title: "Closing a workspace closes its shells",
      changes: [
        ["fix", "Closing a workspace window now closes the terminals it was holding. They used to keep running with nothing anywhere showing them, so a build or a dev server started in a workspace went on running until WinT itself was closed."],
        ["new", "What a workspace's terminals leave behind is checked the same way closing a single terminal already was: anything still running afterwards appears in WinT's status bar, with what it is and a button to kill it."],
        ["better", "Alt+F4 on a workspace now puts the window away as properly as the cross does - the browser panel and every shell are closed either way."],
      ],
    },
    {
      version: "0.78.0",
      date: "2026-09-04",
      title: "You can see what the agent is doing",
      changes: [
        ["new", "A running turn now shows its work as it happens: every tool the agent starts appears the moment it starts, with a live dot, and turns into a tick or a red cross carrying the first line of what came back. A step that only ever said it started could not be told from one that had hung."],
        ["new", "When the agent needs permission to run something, the chat says so on its own line instead of going quiet. Nothing in the chat can answer a permission prompt - the CLI is driven without anything to ask - so the line carries the button that opens the same conversation in a terminal, where you can approve it."],
        ["new", "Claude's thinking is shown while it thinks, dimmed and folded to a few lines, with the rest openable in place."],
        ["new", "The waiting line names the phase the CLI says it is in - asking the model, running a tool, compacting - and otherwise names the step still running, rather than always saying Thinking."],
        ["new", "A finished turn ends with what it took: how long, how many tokens, what it cost."],
        ["better", "Pasting a wall of text into the chat no longer buries the conversation - anything over a dozen lines folds to its opening lines, with a line that opens and closes the rest."],
        ["better", "An answer that carries on after a tool call now starts its own block instead of being appended to the bubble above the steps."],
        ["better", "The waiting line and the tab's live dot last until the turn actually ends, rather than stopping the moment the last token arrived."],
        ["better", "Cursor and Codex steps also appear as they start, and gain an outcome when they end."],
        ["fix", "A conversation no longer gets stuck on \"Session ID … is already in use\". A tab now knows its conversation exists from the moment the CLI names it, rather than only once the turn it is streaming has finished - so the next question resumes it instead of trying to start it again. A tab already in that state picks itself back up on the next try."],
        ["fix", "Pressing Enter twice while a turn is still running no longer starts a second run of the same conversation."],
        ["fix", "Adding a conversation from a pane's + menu no longer throws when the click lands on a node a redraw has already replaced."],
      ],
    },
    {
      version: "0.77.0",
      date: "2026-09-04",
      title: "The empty browser panel is a play button",
      changes: [
        ["new", "A workspace with nothing running opens on a big play button carrying the command that starts the project - npm run dev, cargo run, whatever the folder actually says. Pressing it types the command into the terminal below, and the panel opens on the address the server prints."],
        ["new", "The command sits in a box you can edit when the guess is wrong, and what you type there is kept for that project."],
        ["better", "The address bar shows where the browser panel actually is - a link followed inside the page, a redirect, an app rewriting its own address - instead of only the address it was told to open. Its empty state no longer suggests a localhost port that was never there."],
        ["fix", "Shrinking the window or dragging a divider now resizes the page in the browser panel with it, instead of leaving it drawn over the terminal at its old size."],
      ],
    },
    {
      version: "0.76.1",
      date: "2026-09-04",
      title: "Save & upload keeps its own height",
      changes: [
        ["fix", "Narrowing the sidebar no longer squeezes Save & upload into a scrollbar. Save, Upload and Get wrap onto more rows when they no longer fit side by side, and the panel is given exactly the height everything it is showing needs - header included, whether or not that header has wrapped."],
        ["better", "The panel re-measures itself when the window is resized as well as when a divider is dragged, and stops growing before it would squeeze the panel above it out of the column."],
      ],
    },
    {
      version: "0.76.0",
      date: "2026-09-04",
      title: "Every agent tab can reopen an earlier conversation",
      changes: [
        ["new", "The Agent panel keeps the conversations this project has had before. The history button on a tab opens the list - what it was about, when it was last touched, how many questions it took - and picking one replays it into that tab and carries on with it."],
        ["better", "The tabs now sit on a row of their own, and the row underneath names the conversation on screen and carries the buttons that act on it. Before, those buttons sat beside the whole strip and it was not clear which conversation they would hit."],
        ["fix", "A conversation opened from history is still the same conversation after the window is reloaded, instead of the next question starting over."],
      ],
    },
    {
      version: "0.75.1",
      date: "2026-09-04",
      title: "All / Changed survives a narrow sidebar",
      changes: [
        ["fix", "Squeezing the files panel no longer puts a scrollbar inside the All / Changed switch and hides half of it. The switch drops whole onto a second line of the panel header instead, with both words still readable."],
      ],
    },
    {
      version: "0.75.0",
      date: "2026-09-04",
      title: "The agent chat shows its work",
      changes: [
        ["new", "A chat that is working says so: a line with a spinner and the seconds it has been running appears the moment you send, and stays up between steps instead of leaving the panel blank."],
        ["new", "Steps the agent takes - files read, edits made, commands run, searches - are grouped into one block between answers. The three most recent stay visible and the rest fold behind a line that opens them in place."],
        ["better", "Answers are written out rather than pasted in, with a caret on the line being written, so a reply that arrives in one piece reads the same way as one that arrives token by token."],
        ["better", "Codex now names what it did - the commands it ran and the files it changed - the way the other agents already did."],
        ["fix", "Scrolling back through a conversation is no longer yanked to the bottom by every new token; the log follows along only when it was already at the end."],
      ],
    },
    {
      version: "0.74.5",
      date: "2026-09-03",
      title: "The browser follows the dev server again",
      changes: [
        ["fix", "Starting a dev server in a workspace terminal points the browser panel at it again. The panel was watching for the announcement but threw the moment one arrived, so it sat on its empty page no matter what the terminal printed."],
        ["better", "The address is now found however the server spells it - https, 0.0.0.0 and [::1] as well as localhost and 127.0.0.1 - and a 0.0.0.0 is turned into localhost, which is the one a browser can actually open."],
        ["better", "Opening a workspace whose dev server is already running points the browser at it straight away, instead of waiting for a restart to hear the address."],
      ],
    },
    {
      version: "0.74.4",
      date: "2026-09-03",
      title: "The gap under Save & upload is gone",
      changes: [
        ["fix", "The blank strip under Save & upload in a workspace is gone, and the Files panel above it now really does take the rest of the column. 0.74.2 only looked like it fixed this."],
      ],
    },
    {
      version: "0.74.3",
      date: "2026-09-03",
      title: "Send button back on the row",
      changes: [
        ["fix", "The agent chat's Send button sits beside the message box again, instead of wrapping onto its own line below it."],
      ],
    },
    {
      version: "0.74.2",
      date: "2026-09-03",
      title: "Files fills the column again",
      changes: [
        ["fix", "The Files panel in a workspace now fills the rest of the left column below Save & upload, instead of leaving a blank gap at the bottom of the column."],
      ],
    },
    {
      version: "0.74.1",
      date: "2026-09-03",
      title: "Open in VS Code opens the right project",
      changes: [
        ["fix", "Open in VS Code from a workspace file preview now opens (or reuses) that project's own window, instead of dropping the file into whichever window VS Code last had active."],
      ],
    },
    {
      version: "0.74.0",
      date: "2026-09-03",
      title: "A file preview you can edit",
      changes: [
        ["new", "A previewed file can now be edited in place - typing shows a dot and a Save button on the header, and the change is highlighted live as you type."],
        ["new", "Leaving an edited file - closing the preview, opening another file, or closing the window - now asks whether to save it or discard the change."],
        ["fix", "Open in VS Code now finds VS Code even when it was installed after the app last started, instead of silently doing nothing."],
        ["fix", "A workspace window's title bar now shows the same icon as its taskbar entry, instead of the main app's icon."],
      ],
    },
    {
      version: "0.73.0",
      date: "2026-09-03",
      title: "Overview opens on last scan",
      changes: [
        ["better", "Opening the overview now shows the projects from the last scan right away, in the same order, instead of waiting on a fresh one - a rescan still runs behind it and updates cards one by one as results land."],
      ],
    },
    {
      version: "0.72.1",
      date: "2026-09-03",
      title: "Save & upload sized to fit",
      changes: [
        ["fix", "The Save & upload panel now takes only the height its message box and buttons need, and the Files panel above it gets the rest - the divider between them no longer drags, since there's nothing left for it to decide."],
      ],
    },
    {
      version: "0.72.0",
      date: "2026-09-03",
      title: "Several conversations at once",
      changes: [
        ["new", "The Agent panel now holds conversations as tabs, so you can have more than one open at a time - including several of the same agent - switch between them, drag to reorder, or drag a tab to the edge to split the panel into two."],
        ["better", "The Agent panel fills the whole height of its column again; it used to stop halfway down with blank space below it."],
      ],
    },
    {
      version: "0.71.0",
      date: "2026-09-03",
      title: "A file preview that reads like code",
      changes: [
        ["new", "Clicking a file in a workspace's Files panel now shows it with syntax highlighting and line numbers, instead of plain text."],
        ["new", "Image files (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG) open in the preview as a picture rather than raw bytes."],
        ["new", "The preview header now has Reveal in Explorer and Open in VS Code buttons for the file being shown."],
      ],
    },
    {
      version: "0.70.6",
      date: "2026-09-03",
      title: "A workspace theme of its own",
      changes: [
        ["new", "A workspace window's light or dark colors can now be set separately from the main window's, in Settings: align with the app, or pin it to light or dark."],
      ],
    },
    {
      version: "0.70.5",
      date: "2026-09-03",
      title: "A workspace of its own",
      changes: [
        ["better", "Workspace windows now carry their own taskbar icon instead of the main WinT icon, so an open workspace is easy to pick out among other windows."],
        ["fix", "A workspace window now follows light/dark mode like the rest of the app, instead of always opening dark. Its terminal panel keeps its own fixed terminal colors either way."],
      ],
    },
    {
      version: "0.70.4",
      date: "2026-09-03",
      title: "A terminal comes home",
      changes: [
        ["fix", "Popping a terminal out of a workspace and docking it back in now actually returns it to that workspace, instead of silently failing to dock."],
      ],
    },
    {
      version: "0.70.3",
      date: "2026-09-03",
      title: "Agent panel restored",
      changes: [
        ["fix", "Restored the workspace Agent panel to switch between Claude, Cursor, Copilot, Codex and Gemini, with cached install checks and a spinner while rechecking."],
      ],
    },
    {
      version: "0.70.2",
      date: "2026-09-03",
      title: "The status bar is gone",
      changes: [
        ["better", "The status bar that said transient things (Went back, Browsing..., Resized) has been removed to free vertical space. Errors and important feedback already surface in the relevant panels."],
      ],
    },
    {
      version: "0.70.1",
      date: "2026-09-03",
      title: "Room for a long branch name",
      changes: [
        ["fix", "A long branch name in Save & upload can wrap onto a second line, and the panel grows with it instead of clipping the name."],
      ],
    },
    {
      version: "0.70.0",
      date: "2026-09-03",
      title: "Branches, and git in its own words",
      changes: [
        ["new", "The branch in a workspace's Save & upload panel is a menu of every other branch: pick one and the workspace checks it out. When git refuses because it would tread on work you have not saved, it says so in its own words."],
        ["new", "Settings can put that panel into git's vocabulary — commit, push, pull, branch — instead of spelling out what each button does. Every open workspace changes its words the moment you turn it on."],
        ["fix", "A terminal popped out of a workspace docks back into that workspace, however it left it. Which dock is holding which terminal is now written where every window can read it, rather than asked for over a broadcast and answered too late."],
        ["better", "Save & upload takes the height of what it is showing instead of a fixed slice of the column, so the file list above it keeps everything else."],
      ],
    },
    {
      version: "0.69.4",
      date: "2026-09-03",
      title: "Two things a workspace panel no longer does",
      changes: [
        ["fix", "Panel headers no longer carry a grip that suggests they can be dragged to another slot. They never could: a window that takes file drops - which is how an attachment reaches the chat - never sees a drag inside the page, so the gesture was drawn but dead."],
        ["better", "Save & upload takes a fixed height under the file list rather than a share of the column. It is a line of state, a message box and three buttons, and everything it was not using now goes to the files above it."],
      ],
    },
    {
      version: "0.69.3",
      date: "2026-09-03",
      title: "The terminal panel loses its second headline",
      changes: [
        ["better", "The terminal panel in a workspace no longer carries a header above its tab strip. The strip already says which terminal each tab is, so the bar above it was the same headline twice - and a row of the panel spent on it, which the terminal now gets instead. The handle that drags the panel between slots sits at the head of the strip."],
        ["fix", "A panel can be dragged to another slot from the foot of the window, where the bottom panel hangs whenever there is no center panel for it to sit under."],
      ],
    },
    {
      version: "0.69.2",
      date: "2026-09-03",
      title: "Known agents open without waiting",
      changes: [
        ["better", "An agent whose CLI already worked on this computer opens straight into the chat. WinT still looks again in the background, and Check again still shows the spinner when you ask it to."],
      ],
    },
    {
      version: "0.69.1",
      date: "2026-09-03",
      title: "The browser panel opens where you left it",
      changes: [
        ["new", "The browser panel comes back on the page it was showing when you last closed the window, with the address in the box, instead of on the empty card that asks you to start a dev server."],
      ],
    },
    {
      version: "0.69.0",
      date: "2026-09-03",
      title: "Several agents at once",
      changes: [
        ["new", "The Agent panel holds a strip of conversations rather than one at a time: open Claude, Cursor, Copilot, Codex and Gemini together, or two of the same one, and switch between them the way you switch terminals. Each has its own CLI running, so two of them can be working on the same project at once."],
        ["new", "A conversation that is not on screen keeps answering. Its tab shows a pulsing dot while it works, the status bar says when it has answered, and switching to it shows everything it said while you were reading another."],
        ["better", "The plus on the strip starts another conversation with whichever agent you pick; the cross closes one and stops whatever it was answering. The last conversation stays, because a panel with none has no way back to an agent."],
        ["better", "A workspace reopens with the conversations it had open, in the same order, with the same one on top."],
      ],
    },
    {
      version: "0.68.0",
      date: "2026-09-03",
      title: "Paste a screenshot into the chat",
      changes: [
        ["new", "The workspace chat takes attachments. Paste a screenshot straight into the composer, or drag files onto the window, and they go up with your next message — Claude, Cursor, Copilot, Codex and Gemini all get them the same way."],
        ["new", "Text files are attachments too, whatever they are called: a log, a diff, a stack trace, a config, an extensionless Makefile. Anything binary is turned away rather than pasted in as noise."],
        ["new", "A paste too long to read in a three-line composer becomes a text file instead of a wall of text, so what you typed is still visible above what you pasted."],
        ["better", "Each attachment shows as a chip you can take back off before sending, with the path it will be given, and stays on the message once it has gone up."],
      ],
    },
    {
      version: "0.67.6",
      date: "2026-09-03",
      title: "A copilot that cannot answer is not installed",
      changes: [
        ["fix", "The Copilot panel no longer offers a chat that can never answer. VS Code's Copilot extension leaves a launcher called copilot on PATH that reports success while saying it cannot find the CLI, and WinT took that sentence for a version number and showed it as the installed Copilot. A version has to look like one now, and where several copilots answer to the name, the one that actually runs is used."],
        ["better", "Claude, Cursor, Codex and Gemini are checked the same way, so none of them can be reported as installed by something merely answering to the name."],
      ],
    },
    {
      version: "0.67.5",
      date: "2026-09-03",
      title: "Closing the file preview closes it",
      changes: [
        ["fix", "Closing a file preview in a workspace now puts it away. With no page loaded in the browser panel there was nothing covering the preview, so it stayed on screen and the button looked broken."],
      ],
    },
    {
      version: "0.67.4",
      date: "2026-09-03",
      title: "The address bar follows the page",
      changes: [
        ["fix", "Follow a link inside the browser panel and the address above it now changes with the page. It used to show whatever was last typed or detected, so after two clicks the box and the page disagreed, and Back landed somewhere the box could not name. Redirects and posted forms report themselves the same way."],
      ],
    },
    {
      version: "0.67.3",
      date: "2026-09-03",
      title: "The preview fits, and says where the file is",
      changes: [
        ["new", "The file preview has a button that shows the file in File Explorer, with the file already picked out in its folder."],
        ["fix", "A picture bigger than the panel is sized down to fit it instead of overflowing and having to be scrolled."],
      ],
    },
    {
      version: "0.67.2",
      date: "2026-09-03",
      title: "Agent install check shows a spinner",
      changes: [
        ["fix", "Switching to an agent or opening the panel no longer flashes \"isn't installed\" while WinT is still looking for the CLI — it says it is checking, with a spinner, until the answer is in."],
      ],
    },
    {
      version: "0.67.1",
      date: "2026-09-03",
      title: "A workspace terminal comes home",
      changes: [
        ["fix", "A terminal popped out of a workspace docks back into that workspace and not into the main window, whatever else is open - and the terminal panel opens for it if it had been put away. Only once the workspace itself has closed does WinT take such a terminal in, rather than leave a shell running with no window showing it."],
      ],
    },
    {
      version: "0.67.0",
      date: "2026-09-03",
      title: "The workspace file preview reads like code",
      changes: [
        ["new", "Files opened from a workspace's file list are syntax coloured - JavaScript, TypeScript, Rust, Python, the C family, Go, Java, C#, PHP, shell and PowerShell, SQL, CSS, HTML and XML, JSON, YAML, TOML, INI and Markdown - with numbered lines down the side that stay put when a long line is scrolled sideways."],
        ["new", "Images open in the preview instead of being turned away as binary: PNG, JPEG, GIF, WebP, BMP, AVIF, ICO and SVG, drawn on a chequerboard so transparency shows as transparency, up to 16 MB."],
        ["better", "The preview header says what it is showing - the language and the line count for a file, the pixel size and the file size for an image."],
      ],
    },
    {
      version: "0.66.1",
      date: "2026-09-03",
      title: "The assistant routes on meaning, not on words",
      changes: [
        ["fix", "The assistant no longer overrides its own routing when your question happens to contain a word like ping, binary or hex - it reads what you asked and picks the area itself, so \"helping\" or \"mapping\" no longer sends a question to Path Ping."],
      ],
    },
    {
      version: "0.66.0",
      date: "2026-09-03",
      title: "The workspace terminal is the terminal",
      changes: [
        ["new", "The terminal in a workspace is WinT's own terminal panel: several shells in tabs, a split down the middle, every shell type from the menu, restart a tab as another shell, drag tabs to reorder them, and drag one out into a window of its own."],
        ["better", "A workspace remembers which terminals it had open and brings them back, in the same order, the next time it opens - and keeps its own list, so its terminals and WinT's never turn up in each other's windows."],
        ["better", "Shell colours, markers, the default shell and the history settings are one answer for the whole app: a workspace terminal follows what WinT's settings say, and follows a change to them as it is made."],
        ["fix", "A terminal popped out into its own window now docks back into the window it came from rather than into whichever one heard first."],
      ],
    },
    {
      version: "0.65.0",
      date: "2026-09-03",
      title: "Codex in the Agent panel",
      changes: [
        ["new", "OpenAI's Codex CLI joins the Agent panel beside Claude, Cursor, Copilot and Gemini — install it, sign in, ask, stop, open the conversation in a terminal, and browse earlier chats for this project."],
      ],
    },
    {
      version: "0.64.1",
      date: "2026-09-03",
      title: "The AI panel says what it is for",
      changes: [
        ["better", "A new chat in the AI panel now explains that the assistant drives WinT and Windows itself - and when what you want is a coding agent, it names your own command-palette shortcut and the word to type to open a workspace."],
      ],
    },
    {
      version: "0.64.0",
      date: "2026-09-03",
      title: "Copilot and Gemini in the Agent panel",
      changes: [
        ["new", "GitHub Copilot joins the Agent panel beside Claude and Cursor — install the CLI, sign in, ask, stop, open the conversation in a terminal, and browse earlier chats for this project."],
        ["new", "Google's Gemini CLI is there too, with the same install, chat, history and terminal path as the other agents."],
      ],
    },
    {
      version: "0.63.0",
      date: "2026-09-03",
      title: "Claude and Cursor in one Agent panel",
      changes: [
        ["new", "The chat panel is now Agent: switch Claude Code and Cursor Agent with a control in the header, the same way the terminal picks a shell. Each keeps its own conversation, install state and history."],
        ["new", "Cursor Agent talks in the same panel — install, sign in, ask, stop, open the conversation in a full terminal, and browse earlier chats for this project."],
        ["better", "The right column no longer reserves an empty second slot for Cursor. One agent panel is enough; drag another panel there if you want the split."],
      ],
    },
    {
      version: "0.62.2",
      date: "2026-09-03",
      title: "Closing a file shows the browser again",
      changes: [
        ["fix", "Closing a file preview in the browser panel puts the browser back — the live page if one is open, or the empty state if not. The preview used to leave a blank hole."],
        ["better", "The browser address box no longer pretends localhost:3000 is already typed in. Its placeholder is just Address."],
      ],
    },
    {
      version: "0.62.1",
      date: "2026-09-03",
      title: "Hiding the browser leaves the chats",
      changes: [
        ["fix", "Hiding the workspace browser no longer takes the chats with it. The divider next to the browser was leaving the grid, and the right column slid into the gap and collapsed."],
        ["fix", "A workspace slot that has no panel in it is no longer drawn as an empty box. The right-bottom place held for Cursor was showing blank until that panel exists."],
      ],
    },
    {
      version: "0.62.0",
      date: "2026-09-03",
      title: "The chat writes, and remembers",
      changes: [
        ["new", "Answers are written out as they arrive instead of landing in jumps. The text is let out at the speed it is coming in, so a long answer reads as writing and never falls behind."],
        ["new", "A line under the conversation says what Claude is doing and how long it has been at it - Thinking, Reading, Running a command - from the moment you press Enter. The first question no longer looks like nothing happened."],
        ["new", "A clock in the corner of the chat opens every earlier conversation this project has had, newest first, with what you asked and when. Pick one and it comes back into the panel and carries on - conversations held in a terminal included."],
        ["new", "The browser panel has back, forward and a Go button, so an address you type goes somewhere without having to know that Enter was the only way to send it."],
        ["better", "Panels no longer carry a close button in their own header. The toolbar above already shows and hides them, and a panel that could close itself but not reopen itself was a door with a handle on one side."],
        ["fix", "Open in your real browser now opens the address in the box rather than only the one already loaded, and says what it did. Typing somewhere new and reaching for it did nothing at all, silently."],
      ],
    },
    {
      version: "0.61.1",
      date: "2026-09-03",
      title: "An answer about signing in is not a demand to sign in",
      changes: [
        ["fix", "Asking Claude something whose answer mentions signing in no longer wipes the chat and replaces it with the sign-in card. Any answer containing the words was being read as the CLI refusing to work; now only the CLI's own message counts, and an answer that arrives takes the card back down."],
      ],
    },
    {
      version: "0.61.0",
      date: "2026-09-03",
      title: "One conversation, two ways to see it",
      changes: [
        ["new", "The Claude chat and Claude's own interface are now the same conversation. Open it in a terminal from the chat header, do whatever the chat cannot - approve a command Claude wants to run, use a slash command, sign in - then close the terminal and carry on in the chat with all of it in the history."],
        ["new", "When a turn ends badly the chat says what probably happened and offers the way through. In chat mode Claude reads and edits freely, but anything it would normally ask you about it simply declines, because there is nobody to ask."],
        ["better", "That terminal opens over the whole window rather than in a pane. Claude's interface is a full-screen program, and cramming it into a narrow column is the thing this panel was built to stop. Escape closes it."],
      ],
    },
    {
      version: "0.60.1",
      date: "2026-09-03",
      title: "A tool that fails to open offers you another go",
      changes: [
        ["new", "A tool that could not open now has a Try again button on the error, instead of leaving you with the reason and no way to act on it."],
        ["fix", "Leaving a tool that failed to open throws it away. It was being kept warm like a working one, so coming back showed you the same cached error page without ever retrying."],
      ],
    },
    {
      version: "0.60.0",
      date: "2026-09-03",
      title: "Claude is a chat, not a terminal",
      changes: [
        ["new", "The workspace Claude panel is a real conversation now - your message, Claude's answer as it is written, and a line for each file it reads or edits. It was running the CLI's own full-screen interface in a narrow pane, which is why it opened onto theme pickers, boxes and wrapped ASCII art."],
        ["new", "Not installed? The panel says so and installs it for you, with npm's output in the panel rather than a terminal you have to answer. Not signed in? It says that too, and opens a terminal for the one step that genuinely needs one."],
        ["better", "Still your Claude Code, still your account. WinT asks for no API key, stores no credentials and reads none - it starts the CLI you installed and shows what it says."],
      ],
    },
    {
      version: "0.59.0",
      date: "2026-09-03",
      title: "The workspace browser finds your dev server",
      changes: [
        ["fix", "Starting a dev server in a workspace terminal now opens it in the browser panel. The address was being looked for in what the program wrote, and Windows does not hand that over unchanged - it repaints the screen, and a coloured, aligned banner like Nuxt's or Vite's arrives in pieces with the address split between them. It is read off the screen now, where it is one piece however it got there."],
        ["better", "Showing only changed files keeps the tree, with every folder holding a change already open, instead of flattening everything into one list of names."],
        ["better", "Hiding the workspace browser no longer leaves a hole where it was. The file list and the chat close up against each other and share the width."],
        ["better", "Project cards are down to Workspace, Code and Terminal. Pull has gone the way of Run - it is still on the project itself, in the table view and in the command palette."],
      ],
    },
    {
      version: "0.58.0",
      date: "2026-09-03",
      title: "The workspace says it is Alpha",
      buildChecksum: "20f35cc1e76cc91304853777a957680aa32ce431a72f4bbd02a6f393e7cf24ee",
      changes: [
        ["new", "The workspace window carries the same Alpha badge every tool does, and clicking it explains what that means: built, not yet put through its paces. Check what it tells you before acting on it."],
        ["better", "Project cards no longer carry a Run button. A card is where a project is recognised; running it is something you do once you are looking at it, and Run is still on the project itself, in the table view and in the command palette."],
      ],
    },
    {
      version: "0.57.2",
      date: "2026-09-03",
      title: "All or Changed, in words",
      changes: [
        ["better", "The workspace file list now says which files it is showing: an All / Changed switch instead of a funnel icon that could have meant anything. The Changed side carries the number, so you can see how much is waiting without switching to it."],
      ],
    },
    {
      version: "0.57.1",
      date: "2026-09-03",
      title: "Workspace dividers move",
      changes: [
        ["fix", "Dragging a divider in a workspace did nothing at all. The new size was being written where the stylesheet's own value overrode it, so every drag was thrown away."],
        ["better", "The dividers are easier to grab - the line stays thin, the target either side of it is not."],
        ["better", "The save-and-upload panel now starts small. It is a message box and three buttons, so the file list above it gets most of the column."],
      ],
    },
    {
      version: "0.57.0",
      date: "2026-09-03",
      title: "Workspaces",
      changes: [
        ["new", "The dev box is now called the workspace - on the project card, in the command palette and in the window title."],
        ["fix", "The workspace terminal opened onto \"Unknown terminal shell.\" instead of a shell. It was asking for a profile by a name that does not exist rather than for whichever shell this computer has."],
        ["fix", "The workspace stopped responding shortly after it finished loading. A terminal announcing a dev server held a lock while telling the rest of the app about it, and the question \"what is this terminal serving?\" was being answered on the thread that draws the window - so the two met and the window stopped."],
        ["fix", "A dev server address printed right at the end of a chunk of terminal output could stop that terminal from printing anything further."],
        ["better", "The save-and-upload panel is just a message box and its buttons now. The file list above it does the listing, and it can be filtered down to only the files you have changed."],
        ["fix", "The Store version of WinT could not open a terminal - it reported that the build does not contain the WinT CLI. The Store package was being assembled without that CLI, and without the tool icons the taskbar jump list uses."],
      ],
    },
    {
      version: "0.56.3",
      date: "2026-09-03",
      title: "The workspace terminal sits under the browser",
      changes: [
        ["better", "The bottom panel no longer runs the full width of the workspace. It sits under the center panel, where the terminal belongs to the browser above it rather than reading as a fourth unrelated strip - and the file list and the chat now run the full height of the window."],
        ["better", "Hide the center panel and the bottom one spreads across the window again, because there is nothing left for it to sit under."],
      ],
    },
    {
      version: "0.56.2",
      date: "2026-09-03",
      title: "The workspace opens",
      changes: [
        ["fix", "The workspace window came up stuck on \"Opening the workspace\" and ignored every click, including its own close button. The window was never granted permission to talk to WinT, so the first thing its page did failed and took the rest of the page with it."],
        ["fix", "The workspace title bar drags the window again, and double-clicking it maximises."],
        ["better", "A workspace that cannot start now says so on its status line instead of sitting there silently. It has no native frame, so a page that dies quietly is a window you cannot even close."],
      ],
    },
    {
      version: "0.56.1",
      date: "2026-09-03",
      title: "The workspace has a button",
      changes: [
        ["fix", "The workspace could only be reached by binding a hotkey to it. Every project card now has a Workspace button next to Code and Terminal, and typing a project name into the command palette offers it too."],
      ],
    },
    {
      version: "0.56.0",
      date: "2026-09-03",
      title: "Workspaces",
      changes: [
        ["new", "Every project can now open a workspace: one window holding the files, a save-and-upload panel, a terminal, a Claude chat and a browser, all pointed at that project. Find it in the command palette as \"Open workspace\"."],
        ["new", "The browser panel fills itself in. Start a dev server in the workspace terminal and the moment it prints a localhost address, the browser opens it - no copying the port across."],
        ["new", "Panels go where you want them. Drag a panel by its title bar onto another to swap the two, drag the dividers to resize, and use the row of icons in the title bar to hide and show any of them. The arrangement is remembered per project."],
        ["new", "The terminal and the Claude chat belong to the workspace but not to its window: close it and reopen it, and whatever was running is still running."],
      ],
    },
    {
      version: "0.55.2",
      date: "2026-09-03",
      title: "The Claude Code terminal sets itself up",
      changes: [
        ["better", "Claude Code is no longer greyed out as unavailable on a computer that does not have it. The terminal opens either way: the pane says what Claude Code is and who it signs in as, offers to install it, and then starts it so you can sign in - without leaving the pane."],
        ["better", "The terminal list marks that entry \"Set up\" instead of \"Unavailable\", and stops marking it once the CLI is there."],
      ],
    },
    {
      version: "0.55.1",
      date: "2026-09-02",
      title: "A popped-out terminal keeps its width",
      changes: [
        ["fix", "Popping a terminal out no longer puts a blank line between every line. The new window opened at a fixed size, and the narrower grid made the shell re-wrap everything already printed - so anything padded to the full width, like a dev server writing its timestamps down the right edge, spilled onto a second, empty-looking row. The window now opens with the width the terminal had in the panel."],
      ],
    },
    {
      version: "0.55.0",
      date: "2026-09-02",
      title: "Claude Code is a terminal type",
      changes: [
        ["new", "Claude Code now sits in the terminal list beside PowerShell and Git Bash. Open one on a project and you get the real Claude chat, in a pane, already in that folder."],
        ["new", "It uses the Claude Code you already have installed and signed in - WinT asks for no API key and stores no credentials. If it is not on this computer, the entry says so and tells you how to install it."],
      ],
    },
    {
      version: "0.54.0",
      date: "2026-09-02",
      title: "DevHQ is now WinT*",
      buildChecksum: "39ce63c9fa9d7e721ecb2cb9ebe59ac63eef613a1bbb1879a9f3fbc4fe24bd67",
      changes: [
        ["new", "DevHQ is now called WinT*. Same app, same license, same everything else - just a new name in the title bar, the Start menu, and everywhere else it's written."],
      ],
    },
    {
      version: "0.53.5",
      date: "2026-09-02",
      title: "A tool that failed to open once now recovers",
      buildChecksum: "e0266b14290ab55e7726a2e1b1e21cd3de37de0638e3243a128a0326a4b0a758",
      changes: [
        ["fix", "A tool's own isolated window could end up with a corrupted environment - most often from being interrupted mid-creation - and once it did, every future attempt to open that same tool failed the same way for good, with no visible way to recover. It now clears that environment and tries once more automatically the next time you open it."],
      ],
    },
    {
      version: "0.53.4",
      date: "2026-09-02",
      title: "Fewer flashes, fewer stalls",
      changes: [
        ["fix", "Windows tools (registry, lock inspector, audio, event log, repair targets, and the CLI's PATH check) no longer flash a console window every time they read from PowerShell."],
        ["fix", "Git could stall on \"Opening Git\" for several seconds if its last-opened repository sat somewhere no longer reachable - a disconnected network drive, an unmounted volume. It now gives up on an unreachable path quickly instead of waiting on it."],
      ],
    },
    {
      version: "0.53.3",
      date: "2026-09-02",
      title: "Search finds the tool you meant",
      changes: [
        ["better", "Search now answers to the words you would actually type. Every tool carries far more of them - the symptom (\"port already in use\", \"no sound\", \"window off screen\", \"cannot delete file\"), the other name for the thing (regedit, netstat, hexdump, caffeine, prettify, epoch), and the neighbouring spellings (sha-256, wi-fi, uuidv4, c#)."],
        ["better", "The Windows repairs are found by what is broken rather than by their names - \"printer stuck\", \"bluetooth\", \"taskbar frozen\", \"flush dns\" and \"usb not recognized\" all land on the right one."],
        ["better", "Rescan, the terminal panel and the per-project Run, Terminal and Pull rows match their common names too, so \"refresh\", \"console\" and \"fetch\" find them."],
      ],
    },
    {
      version: "0.53.2",
      date: "2026-09-02",
      title: "Git opens again",
      changes: [
        ["fix", "Git could stick on \"Opening version history…\" and stay there for good. If it was saved while still reading a repository it recorded that a read was under way, then on the way back waited for a read that had died with the old window - and saved the same flag again. It no longer remembers being mid-read, so it simply reads again."],
        ["fix", "Disk Space Usage could come back showing a scan that was already gone, and could never finish it."],
      ],
    },
    {
      version: "0.53.1",
      date: "2026-09-02",
      title: "A terminal straight into its own window",
      changes: [
        ["new", "A small pop-out button sits next to Terminal in the status bar. It opens a new shell straight in its own window - the bottom panel is never opened on the way and does not flicker, whether it was open or closed."],
      ],
    },
    {
      version: "0.53.0",
      date: "2026-09-02",
      title: "Going back to a tool stops rebuilding it",
      changes: [
        ["new", "The three most recently used tools stay in memory. Leaving one now hides it instead of throwing it away, so going back to it appears at once, still scrolled where you left it and still holding what you had typed - no reload, no loading screen."],
        ["better", "A tool kept in the background stops working while it is there. Process Explorer stops sampling the process table every two seconds and GitHub stops polling for notifications, and both pick up again when you return. Anything you started yourself - a packet capture, a log tail - keeps running."],
        ["better", "Three, not more: each of these tools runs in its own browser process, so a spare costs real memory. The utilities and Windows tools were never affected - they live in the main window and have always stayed loaded."],
        ["fix", "Popping a tool out of its own window now clears the copy held in memory, so docking it back no longer restores the state it had before it was popped out."],
      ],
    },
    {
      version: "0.52.0",
      date: "2026-09-02",
      title: "A tool says what it is while it opens",
      changes: [
        ["new", "Opening a tool no longer shows a blank grey panel while it starts. It shows the tool - by its real name, Process Explorer rather than ports - with a spinner and a shimmering outline of the page that is coming, centred in the space it will fill."],
        ["better", "A popped-out tool window carries its name in the title bar and on the taskbar from the very first frame, instead of reading \"Tool\" until the tool had loaded."],
        ["better", "The line along the bottom now says which tool is opening, and stops saying it the moment that tool has drawn itself."],
        ["better", "The loading line names the step it is really on - reaching WinT, loading the tool, starting it - so a tool that stalls says where."],
        ["fix", "A tool that fails to open now says so on that screen, with the reason. It used to throw you back to the overview and take the explanation with it."],
        ["fix", "Clicking the version in the status bar opens this list again. The window was being brought to the front and then hiding itself in the same breath, because it trusted Windows' answer about whether it had focus - Search already asked the second question that gets this right."],
      ],
    },
    {
      version: "0.51.1",
      date: "2026-09-02",
      title: "Tool windows open sooner",
      changes: [
        ["better", "Tools open faster, especially the first time. Every window carried the whole Material Symbols icon set - 5.2 MB - and no icon could appear until all of it had been read. Each tool keeps its own cache, so each one paid that toll on its first open. WinT now ships only the icons it actually draws: 465 KB, about a ninth of the size."],
        ["fix", "Every icon in the smaller set was checked against the original, one by one, so none of them changed shape or went missing."],
      ],
    },
    {
      version: "0.51.0",
      date: "2026-09-01",
      title: "Split first, choose the shell after",
      changes: [
        ["better", "The split button in a popped-out terminal just splits: side by side, running the same shell as the pane it came from, with nothing to answer first. Click it again to fold the second pane away."],
        ["new", "Right-click a pane tab to restart that pane on a different shell - PowerShell 7, Windows PowerShell, Command Prompt, Git Bash, WSL or NuShell - in the same folder and the same place on screen. With one terminal and no tab to aim at, the window title does the same thing."],
        ["better", "The shell menu marks the one the pane is already running and greys out the ones this computer does not have, saying why on hover."],
        ["better", "Dragging a popped-out terminal by its titlebar now only moves the window. Dropping it onto the terminal area was meant to dock it and never landed reliably; the dock button next to it always did."],
      ],
    },
    {
      version: "0.50.1",
      date: "2026-09-01",
      title: "Room for the shell list",
      changes: [
        ["better", "The shells WinT can fetch now use the full width of Settings instead of being squeezed into the narrow control column. Each one has room for its version, what state this computer is in and its button on a single line, and folds to two lines rather than truncating when the window is narrow."],
      ],
    },
    {
      version: "0.50.0",
      date: "2026-09-01",
      title: "Split a terminal in its own window",
      changes: [
        ["new", "A popped-out terminal splits like the panel does. The split button in its titlebar offers every shell this computer has - or the same one the pane is already running - side by side or stacked."],
        ["new", "Each pane in a split window has its own tab saying which shell it is, in the same colours and codes the panel uses, so the two sides can never be mistaken for each other. The tab carries the folder and a cross that closes just that pane."],
        ["new", "The divider between two panes can be dragged, in a popped-out window as well as in the panel. Closing one pane leaves the other with the whole window instead of taking the window with it."],
        ["better", "Clicking a pane makes it the one the titlebar, the debug report and `wt` commands are talking about."],
        ["fix", "A `wt split-pane pwsh` line now opens PowerShell 7 when the only copy on the machine is one that is not on PATH - an install that never joined it, or the one WinT downloaded - instead of falling back to Windows PowerShell. The same goes for `nu`."],
      ],
    },
    {
      version: "0.49.0",
      date: "2026-09-01",
      title: "A shell you do not have is now a button",
      changes: [
        ["new", "Settings › Terminal can fetch PowerShell 7, PowerShell Preview, NuShell and Git Bash for you. Each one comes straight from the project that publishes it, is checked against that project's own SHA-256 before anything is unpacked, and lands in WinT's own folder - nothing is installed on the machine and nothing else on it changes."],
        ["new", "A terminal or a `wt` pane that fails because the shell is not installed now offers to get it, instead of quoting a winget command to go and type somewhere else. The offer says how big the download is and which site it comes from."],
        ["new", "A shell WinT downloaded can be removed again from the same place, with the space it is taking shown next to it."],
        ["better", "A shell you installed yourself is always the one that runs. WinT's copy is only ever looked for after PATH and Program Files, so it can never quietly shadow a newer PowerShell or Git you maintain."],
        ["better", "Downloads report their megabytes on the status bar whether or not Settings is open, and can be cancelled mid-transfer; a cancelled or corrupt download is discarded rather than left half-unpacked."],
      ],
    },
    {
      version: "0.48.1",
      date: "2026-09-01",
      title: "The reset names the resolver that is failing",
      changes: [
        ["new", "Wi-Fi & Internet Reset now asks for administrator itself, once, for the run you asked for - the same prompt the hosts file uses. Restarting the adapter and clearing the ARP cache actually happen instead of being refused. Dismiss the prompt and it still does everything that does not need it, and says so."],
        ["new", "The connection list shows the DNS servers each adapter is using, and the reset asks every one of them for a name after it finishes: the system resolver, each configured server, and 1.1.1.1 as a control, each with the time it took. A name that resolves through 1.1.1.1 but not through the router points at the router's resolver rather than the connection."],
        ["fix", "Reset reports no longer come back with mojibake where an accent or a separator should be."],
      ],
    },
    {
      version: "0.48.0",
      date: "2026-09-01",
      title: "Reset the connection that keeps dropping",
      changes: [
        ["new", "Wi-Fi & Internet Reset is a new tool. It lists every connection on the machine with the network it is on, its signal, its address and its gateway, and resets the one you pick: the adapter goes down and up, the DNS and ARP caches go, and a fresh DHCP lease is taken."],
        ["new", "The reset answers with what it found afterwards - the address it came back with, whether the gateway replies, whether the internet is reachable and whether names still resolve - so an intermittent drop-out is either fixed or narrowed down in one click."],
        ["better", "Steps Windows refuses without administrator rights no longer abandon the reset. Everything else still runs, and the report names what was refused and says to run WinT as administrator for those."],
        ["fix", "Adapter and Bluetooth names with accents or symbols in them no longer come back as replacement characters in the repair tools."],
      ],
    },
    {
      version: "0.47.6",
      date: "2026-09-01",
      title: "Missing shells say what to install",
      changes: [
        ["better", "A shell that is not on this computer now reads as \"pwsh isn't installed\" with the command that installs it, instead of quoting the whole command line back with a Windows error number after it."],
        ["better", "The same sentence is what `wt` prints at the prompt and what a popped-out terminal shows, so the answer is the same wherever the pane was asked for."],
        ["better", "Picking a shell WinT cannot find from the terminal menu says how to install that one too, rather than only that it could not start."],
      ],
    },
    {
      version: "0.47.5",
      date: "2026-09-01",
      title: "wt lines written elsewhere run here",
      changes: [
        ["new", "A pane asked to run `pwsh` on a machine without PowerShell 7 runs Windows PowerShell instead, and says so on its first line. The `wt split-pane … pwsh …` lines everyone already has now work on a machine that never installed PowerShell 7, which is the entire point of WinT taking those lines."],
        ["better", "Every other program a pane is asked to run is left exactly as written - a pane quietly running something other than what was asked for would be worse than one that does not open."],
      ],
    },
    {
      version: "0.47.4",
      date: "2026-09-01",
      title: "Terminals stop fighting their own wt",
      buildChecksum: "2d33980a4f74e59449827b85b6debf1885498a78777f63433cc67c61608e3210",
      changes: [
        ["fix", "Opening a terminal no longer fails while a `wt` command is waiting. WinT copied its wt compatibility program over itself every time a shell started, which the running copy of that program blocks - so a split asked for by `wt` could not open the pane it was asking for."],
        ["better", "That program is only replaced when it has actually changed, and a copy still in use is moved aside instead of blocking the update. A shell never fails to open over it again."],
        ["better", "The failure dialog only names the program when the program is what failed, rather than blaming it for anything that went wrong on the way to the pane."],
      ],
    },
    {
      version: "0.47.3",
      date: "2026-09-01",
      title: "wt answers in the shell",
      changes: [
        ["new", "`wt` now waits for WinT and reports back into the terminal it was typed in: a pane that could not start prints the reason and exits non-zero, so a script that chains commands stops instead of carrying on as though the pane were there."],
        ["new", "`wt --help` prints what WinT supports at the prompt rather than only flashing it in the status bar."],
        ["better", "A `wt` command from a terminal WinT no longer holds says so at the prompt instead of returning silently."],
      ],
    },
    {
      version: "0.47.2",
      date: "2026-09-01",
      title: "A pane that cannot start says so",
      changes: [
        ["fix", "A `wt` command whose program is not installed - `split-pane … pwsh` on a machine without PowerShell 7 - now names that program instead of blaming the shell profile the pane would have used, which was always one that works."],
        ["fix", "The same failure in a popped-out terminal is written across that window's title instead of only into a console nobody reads."],
      ],
    },
    {
      version: "0.47.1",
      date: "2026-09-01",
      title: "wt split-pane lands again",
      changes: [
        ["fix", "`wt split-pane` and the other Windows Terminal commands work in WinT's terminals again: the queue WinT reads them from stopped for the rest of the run the moment it could not see a window, so every command after that was accepted and then thrown away."],
        ["better", "A `wt` command WinT does not take now says so in the shell instead of returning as though it had worked, and one from a terminal WinT no longer holds says so in the panel."],
      ],
    },
    {
      version: "0.47.0",
      date: "2026-09-01",
      title: "Direct AI model management",
      buildChecksum: "6ee70495927c95f80b0d9bcf74f993c3765d01690e8221040a264691609916f6",
      changes: [
        ["new", "Assistant settings include a Manage models shortcut that opens the pinned AI sidebar directly on installed models, downloads, and provider configuration."],
      ],
    },
    {
      version: "0.46.4",
      date: "2026-09-01",
      title: "Always-pinned AI",
      changes: [
        ["better", "The AI assistant always opens pinned beside WinT, and its redundant pin/unpin control has been removed."],
      ],
    },
    {
      version: "0.46.3",
      date: "2026-09-01",
      title: "AI beside Terminal",
      changes: [
        ["better", "The AI assistant button now lives in the bottom status bar immediately beside Terminal instead of occupying the title bar."],
      ],
    },
    {
      version: "0.46.2",
      date: "2026-09-01",
      title: "Compact pinned-tool shelf",
      changes: [
        ["better", "The expanded pinned-tools shelf has a small Compact button that returns pins to the status bar and restores the More control for overflow."],
      ],
    },
    {
      version: "0.46.1",
      date: "2026-09-01",
      title: "Visible pinned-tool overflow",
      changes: [
        ["fix", "The compact toolbar's More button now switches pinned tools to their dedicated wrapping shelf instead of opening a popover that isolated tool webviews could cover."],
      ],
    },
    {
      version: "0.46.0",
      date: "2026-09-01",
      title: "Readable release history",
      changes: [
        ["better", "What's new shows one collapsed row per major/minor release and reveals its main notes and patch releases when expanded."],
      ],
    },
    {
      version: "0.45.5",
      date: "2026-09-01",
      title: "Authorized version-window controls",
      changes: [
        ["fix", "What's new is now authorized to use native window controls, so clicking outside or pressing Escape hides it and dragging its header moves it."],
      ],
    },
    {
      version: "0.45.4",
      date: "2026-09-01",
      title: "Search-style version dismissal",
      changes: [
        ["fix", "What's new now hides its current native window directly on focus loss, using the same dismissal path as Search instead of routing the close through a backend command."],
      ],
    },
    {
      version: "0.45.3",
      date: "2026-09-01",
      title: "Reliable version-window activation",
      changes: [
        ["fix", "What's new confirms native focus after its page is ready, so outside-click dismissal works even when the initial Windows focus event arrived before the page subscribed."],
      ],
    },
    {
      version: "0.45.2",
      date: "2026-09-01",
      title: "Stable version-window focus",
      changes: [
        ["fix", "What's new waits for Windows to confirm that its native window received focus before enabling outside-click dismissal, so it no longer closes while opening."],
      ],
    },
    {
      version: "0.45.1",
      date: "2026-09-01",
      title: "Version window dismissal",
      changes: [
        ["fix", "What's new now closes reliably when its native window loses focus, even when WebView2 continues to report document focus."],
      ],
    },
    {
      version: "0.45.0",
      date: "2026-09-01",
      title: "Navigation above isolated tools",
      changes: [
        ["fix", "Help tool links now navigate through the shell bridge and acknowledge navigation before their isolated webview is replaced."],
        ["fix", "Switching tools from Help or the bottom bar serializes WebView2 teardown and creation, preventing Event Streamer and other isolated tools from freezing the app."],
        ["fix", "The `>` command-search shortcut works inside isolated tools without intercepting text fields or editors."],
        ["new", "What's new opens in a movable, resizable native dialog above every tool, closes with Escape, and dismisses when you click outside it."],
      ],
    },
    {
      version: "0.44.2",
      date: "2026-09-01",
      title: "Visible device tests",
      changes: [
        ["better", "Playback and microphone test buttons disable immediately and show Playing or Testing with a spinner until the test finishes."],
      ],
    },
    {
      version: "0.44.1",
      date: "2026-09-01",
      title: "Visible mute progress",
      changes: [
        ["better", "Mute and Unmute immediately disable the clicked control and show a spinner with the action in progress while Windows applies it."],
      ],
    },
    {
      version: "0.44.0",
      date: "2026-09-01",
      title: "Sound devices that really switch",
      changes: [
        ["fix", "Sound Device Switcher now uses the current Windows audio policy interface and verifies every default-device role before reporting success."],
        ["new", "Every playback and recording endpoint has its own volume and mute controls, playback test, or microphone input test."],
        ["better", "A device is shown as selected only when Windows reports it as the Console, Multimedia, and Communications default."],
      ],
    },
    {
      version: "0.43.4",
      date: "2026-09-01",
      title: "Tools that cannot take down the shell",
      buildChecksum: "945b20b9da431a83649694ffce0c16eafe54a12ca9705bd1568c87fae81e2e5f",
      changes: [
        ["better", "Every tool now runs in an isolated child WebView behind a shared, tool-agnostic shell, so navigation, Search, pins and window controls remain independent of tool failures."],
        ["new", "A versioned tool bridge carries context, state and shell requests between isolated tools and WinT, providing one host contract for current and future tools."],
        ["better", "Tool-specific actions now live inside their tools, including Event Log refresh, Registry reload, Environment scanning and Git help navigation."],
        ["better", "Pop-out and pop-in preserve the correct tool and shell layout without blocking the main window or exposing an intermediate overview."],
        ["new", "Search now opens in its own opaque, movable native window above isolated tools, focuses immediately and includes copyable focus diagnostics."],
        ["better", "Clicking the title-bar search anchors Search over that field, while Ctrl+K continues to open it in the center."],
        ["fix", "Native Search activation no longer dispatches WebView focus synchronously from the Windows hotkey callback, preventing a UI-thread deadlock."],
        ["fix", "Search only scans processes and ports for relevant kill queries instead of starting unnecessary background work whenever it opens."],
        ["fix", "Theme changes immediately repaint both the document and native background of an already-open isolated tool."],
      ],
    },
    {
      version: "0.43.3",
      date: "2026-08-31",
      title: "Clear Cursor activity",
      buildChecksum: "ee2c1acc02f6abc792bd7d102fff8747109d4e0b8df7823406fc55da0f04768c",
      changes: [
        ["fix", "Cursor activity names the tool being used instead of exposing internal timing fields; unknown activity appears neutrally as Thinking."],
      ],
    },
    {
      version: "0.43.2",
      date: "2026-08-31",
      title: "Cursor Agent discovery",
      changes: [
        ["fix", "Cursor Agent now starts through the installed `agent` runtime on Windows even when its PowerShell and command shims are invisible to desktop apps."],
      ],
    },
    {
      version: "0.43.1",
      date: "2026-08-31",
      title: "Home in the title bar",
      changes: [
        ["better", "A small Home button beside the title-bar search returns directly to the project overview."],
      ],
    },
    {
      version: "0.43.0",
      date: "2026-08-30",
      title: "Cloud assistant providers",
      changes: [
        ["new", "Claude, Codex, and GPT can now be configured with your own API key and selected beside local models."],
        ["new", "GPT offers the Luna, Terra, and Sol variants, with Luna selected by default for a newly configured OpenAI provider."],
        ["better", "Cloud API keys persist in Windows Credential Manager instead of browser storage, with an explicit warning about the limits of local credential protection."],
        ["better", "Cloud requests run away from the window thread and show their provider activity and API errors in the assistant."],
        ["better", "Claude, Codex, and GPT responses now stream live, can call WinT's validated project tools, and stop immediately when cancelled."],
        ["new", "Cursor Agent can now be configured as a provider using its API key and official streaming CLI, including visible tool activity and cancellation."],
        ["new", "The tool-call limit defaults to 20 and can be changed from Settings or the model panel for every assistant provider."],
        ["better", "Unused Windows AI provider scaffolding was removed from the assistant backend."],
      ],
    },
    {
      version: "0.42.0",
      date: "2026-08-30",
      title: "Local assistant panel",
      changes: [
        ["new", "A docked assistant can now download a verified local model on demand and run private multi-turn chats without another AI application."],
        ["new", "Three local model sizes can be installed, selected, cancelled during download, and deleted independently."],
        ["better", "The inference runtime and every model larger than 10 MB stay out of the installer and download only after an explicit choice."],
        ["better", "Assistant chats stream into local history and can be stopped without blocking the window."],
        ["better", "Provider-neutral conversations and Rust-controlled tool policy keep local models, Claude, GPT and Cursor integrations isolated."],
        ["fix", "Local chat now hides the inference runtime shell and receives the current WinT project facts instead of guessing what a project contains."],
        ["new", "Assistant answers render safe Markdown with headings, lists, emphasis, inline code and copyable code blocks."],
        ["new", "Read-only project tools can list files, read bounded text files and search project text through a validated four-step Rust agent loop."],
        ["new", "Assistant work is visible as model and tool steps, and questions can pause with two to five clickable answers."],
        ["new", "Pin the assistant to reserve space beside WinT, or leave it unpinned as an overlay; narrow windows automatically keep overlay behavior."],
        ["fix", "Failed assistant requests stop their pending dots, identify rejected tool names in the activity card, and retry safely without executing unknown tools."],
        ["new", "A persistent Think checkbox creates a validated plan, runs its steps sequentially with visible results, and performs a separate final-answer synthesis."],
        ["fix", "An assistant left open and pinned now restores open and pinned with the same reserved workspace width."],
        ["better", "Think plans may contain however many steps the model needs, with every step kept in the scrollable conversation."],
        ["better", "Docked mode now forms a full-height right column while the overview, status bar and terminal share the larger left side."],
        ["better", "Visible Think steps and final answers now appear directly as the local model generates them."],
        ["new", "A quick first-pass intent router selects project, terminal, network, utility or Windows-tool guidance before planning and answering."],
        ["better", "Intent routing now limits context and callable schemas to the selected area; ping requests receive a validated ping tool without unrelated project context."],
        ["new", "Every WinT page, utility, Windows inspector and repair now has a routed AI call list; safe inspections return structured results while interactive or system-changing actions open the exact tool for user control."],
      ],
    },
    {
      version: "0.40.1",
      date: "2026-08-30",
      title: "Favorite projects",
      changes: [
        ["new", "Star a project from the overview card, the table or its detail page. Stars stay across rescans and restarts."],
        ["new", "A Favorites filter chip shows only the projects you have starred."],
      ],
    },
    {
      version: "0.39.2",
      date: "2026-08-30",
      title: "Path Ping window controls",
      changes: [
        ["fix", "Path Ping's Back and Close buttons now return to the overview."],
        ["new", "Path Ping can now be opened in its own dockable window."],
      ],
    },
    {
      version: "0.39.1",
      date: "2026-08-30",
      title: "Path Ping follows the theme",
      changes: [
        ["fix", "Path Ping now uses WinT's light-theme surfaces, text, borders, selections and status colors throughout."],
      ],
    },
    {
      version: "0.39.0",
      date: "2026-08-30",
      title: "Path Ping",
      changes: [
        ["new", "Path Ping traces a destination and shows latency and packet loss at every hop as Windows measures it."],
        ["better", "Probe controls, hop details and a plain-language loss verdict keep route troubleshooting in one view."],
      ],
    },
    {
      version: "0.38.0",
      date: "2026-08-30",
      title: "Disk Space Usage",
      buildChecksum: "134d60bebc9797348a327da06a85a6adf8a281d7dc5d9f6b9475c69e7fa83260",
      changes: [
        ["new", "Disk Space Usage scans one selected drive and draws a live size diagram as folders are measured."],
        ["new", "Click a folder to drill into it, or right-click any area to reveal it in Explorer."],
        ["better", "Disk scans measure several top-level areas in parallel, and switching drives now cancels the active scan immediately."],
        ["better", "Docking a detached tool or terminal now restores and focuses the main WinT window."],
      ],
    },
    {
      version: "0.37.0",
      date: "2026-08-30",
      title: "Local active-window time tracker",
      changes: [
        ["new", "Active Window Time Tracker records application and window-title sessions while WinT is open, pauses after five minutes of idle time, and shows today, 7-day and 30-day summaries."],
        ["new", "Time history stays in an app-local database and can be exported as CSV; tracking is explicitly started or paused from the tool."],
      ],
    },
    {
      version: "0.36.2",
      date: "2026-08-30",
      title: "Images in clipboard history",
      changes: [
        ["new", "Clipboard History captures current and newly copied images, shows thumbnails and full previews with dimensions and size, and can copy an image back to Windows."],
        ["better", "Clipboard History uses an app-local IndexedDB database instead of preference storage and accepts images up to 25 MB."],
      ],
    },
    {
      version: "0.36.1",
      date: "2026-08-30",
      title: "Clipboard history",
      changes: [
        ["new", "Clipboard History keeps up to 250 local text clips with text, link and code filters, pinned entries, inspection, copy-back and explicit forgetting."],
      ],
    },
    {
      version: "0.36.0",
      date: "2026-08-30",
      title: "Hotkeys for anything",
      changes: [
        ["new", "Settings › Hotkeys can bind tools and global actions from the command-palette catalog, with search, filters, conflict warnings and one-click default restoration."],
      ],
    },
    {
      version: "0.35.6",
      date: "2026-08-30",
      title: "History selection stays invisible",
      changes: [
        ["fix", "Choosing a history result replaces the current input with terminal editing keys. Shells that do not bind Ctrl+K no longer print a literal ^K before the command."],
      ],
    },
    {
      version: "0.35.5",
      date: "2026-08-30",
      title: "History shows its source",
      changes: [
        ["better", "The history list shows whether a command came from PSReadLine, Bash history or NuShell history instead of displaying an unavailable time."],
      ],
    },
    {
      version: "0.35.4",
      date: "2026-08-30",
      title: "Reverse search can go forward",
      changes: [
        ["better", "Enhanced history follows native reverse-search controls: Ctrl+R moves to an older match, Ctrl+S goes back toward a newer match, and Ctrl+G cancels."],
      ],
    },
    {
      version: "0.35.3",
      date: "2026-08-30",
      title: "Ctrl+R stays native",
      changes: [
        ["better", "Pressing Ctrl+R again moves to the next matching command, just like the shell's reverse search."],
        ["better", "Enhanced search reads only native shell history. WinT no longer records or saves a separate command history, and refreshes the native files whenever search opens."],
      ],
    },
    {
      version: "0.35.2",
      date: "2026-08-30",
      title: "Honest history times",
      changes: [
        ["fix", "Imported shell history says when its time is unavailable instead of labeling every old command as just run. Commands observed by WinT still show their real relative time."],
      ],
    },
    {
      version: "0.35.1",
      date: "2026-08-30",
      title: "Ctrl+R includes existing history",
      changes: [
        ["fix", "Enhanced Ctrl+R imports existing PowerShell, Bash and NuShell history, so commands run before the feature was installed are searchable too."],
      ],
    },
    {
      version: "0.35.0",
      date: "2026-08-30",
      title: "A better Ctrl+R",
      changes: [
        ["new", "Ctrl+R opens a searchable command history across WinT terminals, ranked by recency, usage or best match, with keyboard actions to run or edit a result."],
        ["better", "Settings › Terminal can turn enhanced Ctrl+R off, handing the shortcut straight back to the shell's built-in history search."],
      ],
    },
    {
      version: "0.34.6",
      date: "2026-08-30",
      title: "Checksum only on Store builds",
      changes: [
        ["fix", "What's new only hashes the running exe for an official Store package. A dev build no longer shows \"Reading this build's checksum\" or a live checksum line."],
      ],
    },
    {
      version: "0.34.5",
      date: "2026-08-30",
      title: "clear clears the terminal",
      changes: [
        ["fix", "`clear` and Clear-Host empty the scrollback as well as the screen. The history above used to stay painted, and Restore settled onto it, so a clear looked like it had done nothing."],
      ],
    },
    {
      version: "0.34.4",
      date: "2026-08-30",
      title: "Resize leaves the terminal where it is",
      changes: [
        ["fix", "Resizing a terminal — the dock, a popped-out window, or the main window — no longer scrolls it. The view stays on the lines you were looking at; only Restore from maximized, and opening a terminal again, place the scroller."],
      ],
    },
    {
      version: "0.34.3",
      date: "2026-08-30",
      title: "Store builds name their checksum",
      buildChecksum: "5263398ecda1c20ff3f8cfea6b9bc01a9dc8c0e1590415e2b7ed2ac82d966543",
      changes: [
        ["new", "What's new names the SHA-256 of the exe you are running, on the current version. A Store package records that same number in the source after the build, so the list on GitHub can be checked against the binary in the Store."],
      ],
    },
    {
      version: "0.34.2",
      date: "2026-08-30",
      title: "Terminal history on or off",
      changes: [
        ["new", "Settings › Terminal has a switch for saving scrollback across restarts. Turn it off and every terminal starts fresh; what it showed is cleared when you close it."],
      ],
    },
    {
      version: "0.34.1",
      date: "2026-08-30",
      title: "The app icon, transparent and one mark",
      changes: [
        ["better", "The app icon is the new transparent artwork everywhere — taskbar, installer, browser tab and the brand mark in the window. There is no separate light-mode app icon anymore."],
      ],
    },
    {
      version: "0.34.0",
      date: "2026-08-30",
      title: "Ctrl+click a link in a terminal",
      changes: [
        ["new", "Hold Ctrl over a link in a terminal and it underlines; click it and it opens in your browser. The address a dev server prints when it starts is now one keystroke away from being open, instead of something to select and copy by hand."],
        ["better", "What counts as a link is deliberately narrow: http, https, and a bare www. address. A file path is not a link, and a scheme a program invented is never handed to Windows on the strength of appearing in output."],
        ["better", "The full stop after a link in a sentence is the sentence's, not the link's - but brackets that were opened inside the address are kept, so a Wikipedia URL still works."],
      ],
    },
    {
      version: "0.33.6",
      date: "2026-08-30",
      title: "Tool icons that match where they sit",
      changes: [
        ["better", "Pop-out tool icons are just the tool glyph — large, transparent, no box — in teal for dark surfaces and charcoal for light ones. The title bar follows the window theme; the taskbar always uses the dark-surface variant so a light window still reads clearly on a dark taskbar."],
      ],
    },
    {
      version: "0.33.5",
      date: "2026-08-30",
      title: "Tool icons for the new mark, light and dark",
      changes: [
        ["better", "Tool pop-out icons use the new app artwork as their base, draw the tool glyph as large as the terminal screen allows, and ship separate light and dark versions for the title bar and taskbar. Re-run npm run tool-icons after changing app-icon.png."],
      ],
    },
    {
      version: "0.33.4",
      date: "2026-08-30",
      title: "Tool pop-out icons you can read at a glance",
      changes: [
        ["better", "Composite tool icons draw the tool glyph almost as large as the terminal panel allows, instead of a small badge in the corner. Re-run npm run tool-icons to refresh them."],
      ],
    },
    {
      version: "0.33.3",
      date: "2026-08-30",
      title: "A tool pop-out carries its own icon",
      changes: [
        ["better", "Popped-out tools can show a composite icon — the app mark with the tool's glyph on a mint badge over the terminal. Run npm run tool-icons after adding tools or changing app-icon.png; if a tool has no generated file, the main icon is used instead."],
      ],
    },
    {
      version: "0.33.2",
      date: "2026-08-30",
      title: "A new face for WinT",
      changes: [
        ["better", "The app icon is new — a code editor over a terminal prompt, in mint and charcoal. Everywhere the icon appears — the window, the taskbar, the Store tile, the brand mark in the UI — picks it up from the same source."],
      ],
    },
    {
      version: "0.33.1",
      date: "2026-08-30",
      title: "The gap after the prompt, and a selection that answers the first time",
      changes: [
        ["fix", "The gap between a prompt and the command after it is gone. A row's columns are drawn as pixels, and a row that scrolled into the history before the terminal could measure its own character kept that guess forever - about one character of empty space by the middle of a line, which is why the gap sat between two pieces of text rather than inside either. The history is now redrawn when the measurement lands, exactly as the screen already was."],
        ["fix", "Ctrl+Shift+Right shrinks a selection on the first press. It used to take two after a Ctrl+Shift+Left, because the two directions were moved by different machinery - one asked the browser, one moved the selection directly, and the browser's first answer afterwards was spent catching up."],
        ["better", "Every selection chord now moves the selection the same way: work out the row and column it should land on, then go there. The browser reads a terminal row as prose and stops its word steps at a change of colour; a word is now found in the row's own text, so Ctrl+Shift+Left and Right step over words rather than over colours."],
      ],
    },
    {
      version: "0.33.0",
      date: "2026-08-30",
      title: "A restored terminal is the terminal, not a picture of one",
      changes: [
        ["better", "Restored history is no longer a reconstruction. WinT used to save what a terminal's cells looked like and paint them back, which is why little things were off - a stray space in front of a command, output that had been coloured by a program coming back plain. Each terminal is now kept as the stream of bytes its shell actually wrote, and opening it feeds those bytes back through the same parser that drew them the first time. The scrollback you get back is not a copy of the old one; it is produced the same way it was produced originally."],
        ["better", "What that fixes, it fixes everywhere at once: wrapping, alignment, colours, cursor addressing, anything a program drew. There is nothing left to reproduce, so there is nothing left to reproduce wrongly."],
        ["better", "Terminal output has left localStorage. A shell's scrollback was never something a browser store should have been holding - it is a file now, one per terminal, capped and trimmed at a point where the stream can safely be cut. Closing a terminal is what ends its history; quitting is not."],
        ["fix", "The panel's own state - which shells, where, in what order - can no longer be lost because one terminal printed too much."],
        ["fix", "Terminals restored once already will start their kept stream from this version. History from before the change is not carried over: it was only ever the picture, and there is nothing in it to replay."],
      ],
    },
    {
      version: "0.32.0",
      date: "2026-08-30",
      title: "Restored terminals come back in colour, and keep coming back",
      changes: [
        ["better", "A restored terminal is the terminal again. Its history was stored as plain text, so everything a command had coloured came back grey - green tests, red errors, a build log's warnings, all flattened. It is now kept as the terminal's own cells and drawn back the way it was printed."],
        ["fix", "A terminal no longer forgets everything but its last session. Each restart saved only what the new shell had printed, so history reached back one run and no further. What a terminal showed before is now carried across every restart, up to the same bounded scrollback."],
        ["new", "Every tool has a Back arrow beside its name, the same one a project's details carry, so the way to the overview is where you already look for it. A tool in its own window does not - that window's title bar is the way out."],
        ["better", "Saving the panel can no longer fail because one terminal printed too much. If the browser refuses the size, the histories are cut back rather than the layout being lost."],
      ],
    },
    {
      version: "0.31.4",
      date: "2026-08-30",
      title: "The terminal answers the moment you press the key",
      changes: [
        ["better", "Arrow up, and every other keystroke, reaches the shell without waiting for the window. Typing used to be handed to the pseudoconsole on the same thread that draws WinT, behind a lock that closing or resizing a terminal can hold for a noticeable moment - so a recalled command could arrive late for no visible reason. Keystrokes now go onto the session's own queue, in the order you typed them, and a thread of its own does the waiting."],
        ["better", "Closing a terminal, resizing one and listing them no longer run on the window's thread either. Tearing a pseudoconsole down blocks until Windows lets go of it, and that pause used to be the window's pause too."],
      ],
    },
    {
      version: "0.31.3",
      date: "2026-08-30",
      title: "A restored terminal starts where you left it",
      changes: [
        ["fix", "Restoring terminals no longer leaves a spare prompt above the live one. The prompt the old shell was standing on was saved as if it were output, so every restart added an empty line before the shell that replaced it. What was saved now stops above that line."],
        ["fix", "Making a terminal shorter no longer throws the last line to the top of the window. It used to scroll all the way past the blank rows below the cursor; it now stops at the end of what has actually been printed, and following live output stops there too."],
      ],
    },
    {
      version: "0.31.2",
      date: "2026-08-30",
      title: "A tool window you move stays where you put it",
      changes: [
        ["fix", "Dragging a popped-out tool by its title bar now just moves the window. Dropping it anywhere over WinT used to pull the tool back into the main window, so an ordinary move across the screen looked like the window had vanished. The dock button in the title bar is the way back in."],
      ],
    },
    {
      version: "0.31.1",
      date: "2026-08-30",
      title: "The typed command sits right after the prompt again",
      changes: [
        ["fix", "What you type no longer drifts away from the end of the prompt. A terminal opened into a panel that was not on screen yet had to guess how wide a character is, and half a pixel of guess became a whole character of gap by the end of a path. It now measures the moment the panel is real and redraws."],
        ["fix", "Typing no longer shoves the output down. A session that fits in the window stays at the top, and one that does not keeps its last line on the bottom edge — before, the first keystroke jumped it to the end whether or not there was anything below."],
      ],
    },
    {
      version: "0.31.0",
      date: "2026-08-30",
      title: "Tables in the terminal line up",
      changes: [
        ["fix", "A command that draws a table, a box or a progress bar now keeps its columns. Every stretch of a line is drawn at the column the shell put it in instead of being flowed after the one before it, so a character the terminal font has to borrow from another font can no longer push the rest of the line sideways."],
        ["fix", "Chinese, Japanese, Korean and emoji take the two columns they are worth. Output containing them used to drift one column further out of line with every one on the row."],
        ["fix", "An accented letter written as a letter plus its accent no longer loses the letter."],
        ["better", "Columns land on whole pixels, so a coloured header sits exactly above the rows under it and coloured runs meet without a hairline of background between them. Ligatures are off, so an arrow in a table is two characters wide like everywhere else."],
      ],
    },
    {
      version: "0.30.1",
      date: "2026-08-29",
      title: "Popped-out tools stop naming themselves twice",
      changes: [
        ["better", "A tool in its own window no longer repeats its name and description in a header inside the page — the window title bar already says both. The Alpha or Beta mark now sits in that title bar beside the name, and still explains itself when clicked."],
      ],
    },
    {
      version: "0.30.0",
      date: "2026-08-29",
      title: "The hosts file is its own tool",
      changes: [
        ["new", "The hosts file has moved out of DNS onto a page of its own, full width, with one long scrolling list — searchable and pinnable like any other tool. DNS links across to it, and still says above its answers when a hosts line is what this machine will really use."],
        ["new", "Any line can be edited in place: click the address or the names and both become fields. Save stages the change alongside every other edit, so nothing reaches the file until Apply."],
        ["fix", "A short window no longer cuts off the bottom of a panel. DNS keeps its Add domain row on screen and scrolls instead, and the hosts page keeps Apply and the safety line in view however little height there is."],
      ],
    },
    {
      version: "0.29.4",
      date: "2026-08-29",
      title: "Folders to scan browse button visible",
      changes: [
        ["fix", "The Folders to scan popover now stays fully on screen, so the folder-browse and remove buttons on the right of each path are visible again."],
      ],
    },
    {
      version: "0.29.3",
      date: "2026-08-29",
      title: "Folders to scan stays on screen",
      changes: [
        ["fix", "The Folders to scan panel no longer hangs off the right edge of the window — it shifts left so the whole editor stays visible."],
      ],
    },
    {
      version: "0.29.2",
      date: "2026-08-29",
      title: "Popped-out terminals close immediately",
      changes: [
        ["fix", "Closing a popped-out terminal ends it straight away, the same as closing a tab in the dock — no more “waiting to finish safely” dialog or Ctrl+C wait."],
      ],
    },
    {
      version: "0.29.1",
      date: "2026-08-29",
      title: "Popped-out DNS works again",
      changes: [
        ["fix", "DNS in its own window now actually resolves: results, the resolver comparison and the hosts file all appear instead of the page sitting there frozen. The Network watcher and the utility tools were stuck the same way in a pop-out window."],
      ],
    },
    {
      version: "0.29.0",
      date: "2026-08-29",
      title: "Search moves into the title bar",
      changes: [
        ["better", "The search box now sits in the title bar, and the row that used to hold it is gone — about 60px more of your projects on screen, with the scan progress bar riding the title bar's bottom edge."],
        ["new", "Settings › General can give pinned tools a shelf of their own above the status bar. The row wraps, so every pin stays visible however many you keep, instead of four chips and a “more” button."],
      ],
    },
    {
      version: "0.28.5",
      date: "2026-08-29",
      title: "Tool pop-out opens without flashing",
      changes: [
        ["fix", "Popped-out tools no longer flash white, then black, then grey before the UI appears — the window stays hidden until the theme and chrome have painted."],
      ],
    },
    {
      version: "0.28.4",
      date: "2026-08-29",
      title: "Event Log no phantom scrollbar",
      changes: [
        ["fix", "Event Log Streamer no longer leaves a permanent scrollbar strip when the window is tall enough for the list — the pane fills with flex instead of a short height calc, and the list only scrolls when events overflow."],
      ],
    },
    {
      version: "0.28.3",
      date: "2026-08-29",
      title: "Restore icon when maximized",
      changes: [
        ["better", "When the main window or a popped-out tool or terminal is maximized, the caption button shows Restore instead of Maximize."],
      ],
    },
    {
      version: "0.28.2",
      date: "2026-08-29",
      title: "Tool pop-out matches the theme",
      changes: [
        ["fix", "A popped-out tool opens in the current light or dark colour instead of flashing black first."],
        ["better", "If opening the tool takes a moment, a spinner shows what is happening."],
      ],
    },
    {
      version: "0.28.1",
      date: "2026-08-29",
      title: "Main window comes back",
      changes: [
        ["fix", "The Network tool no longer declares a global listen that stopped app.js from loading, which had left the main window blank."],
      ],
    },
    {
      version: "0.28.0",
      date: "2026-08-29",
      title: "Watch the packets crossing the wire",
      changes: [
        ["new", "A Network tool captures live traffic with pktmon, the capture engine already in Windows - there is no Npcap, no WinPcap and nothing to install."],
        ["new", "Frames arrive as they happen, each showing the time, the direction, the protocol, both ends, the process that owns the socket and the bytes."],
        ["new", "Filter by port, address or transport before the capture starts so the driver drops what you do not want; exclusions like !mdns are applied to what arrives instead, and the tool says which is which."],
        ["new", "Pick a frame to take it apart layer by layer, down to the captured bytes in hex."],
        ["new", "Export everything captured as a .pcapng that Wireshark opens as it is."],
        ["new", "Throughput, the busiest hosts on the other end, and which network components are being watched, all beside the frames."],
        ["new", "Every tool now carries a badge saying how finished it is - Alpha or Beta - and clicking it explains what each stage promises."],
        ["better", "Network capture needs administrator rights, and the tool says so up front instead of after you press Start."],
      ],
    },
    {
      version: "0.27.3",
      date: "2026-08-29",
      title: "Tool pop-out window buttons",
      changes: [
        ["fix", "Minimise, maximise, dock, pin-on-top and close work on a popped-out tool again — those windows now have the same permissions as a popped-out terminal."],
      ],
    },
    {
      version: "0.27.2",
      date: "2026-08-29",
      title: "Tool pop-out fills the window",
      changes: [
        ["fix", "A popped-out tool now fills the window edge to edge — the title bar is no longer a centred strip with gaps, and the scrollbar sits on the real right edge."],
        ["fix", "Minimise, maximise, dock and close on a popped-out tool respond again; the drag region no longer swallows those buttons."],
      ],
    },
    {
      version: "0.27.1",
      date: "2026-08-29",
      title: "Tool pop-out title bar",
      changes: [
        ["fix", "A popped-out tool's title bar matches the terminal: left-aligned name beside the WinT icon, without a material-icon ligature or the long hint crowding the strip."],
      ],
    },
    {
      version: "0.27.0",
      date: "2026-08-29",
      title: "Pop tools out into their own window",
      changes: [
        ["new", "Any tool can open in its own window from the Pop out button in its header."],
        ["new", "Drag a pinned tool past the edge of WinT to tear it into a new window, the same way terminal tabs do."],
        ["better", "Dock a popped-out tool back with the dock button, or by dragging its title bar onto WinT; closing the window leaves the tool available from its pin."],
      ],
    },
    {
      version: "0.26.5",
      date: "2026-08-29",
      title: "DNS answers say which name they belong to",
      changes: [
        ["fix", "Every DNS answer now shows the name it is for above the value, so a CNAME reads as login.broker -> the target instead of a target on its own."],
        ["better", "An answer for a name other than the one you asked about - the far end of a CNAME chain - is highlighted, so a redirected lookup is obvious."],
      ],
    },
    {
      version: "0.26.4",
      date: "2026-08-29",
      title: "Pinned tools click and drag",
      changes: [
        ["fix", "Pinned tools capture the pointer only after movement starts, so a normal click opens the tool while a drag still reorders it."],
      ],
    },
    {
      version: "0.26.3",
      date: "2026-08-29",
      title: "Pinned-tool dragging works in the WebView",
      changes: [
        ["fix", "Pinned tools now use captured pointer movement instead of unreliable browser drag events, so insertion zones appear and dropping changes their order."],
      ],
    },
    {
      version: "0.26.2",
      date: "2026-08-29",
      title: "Pinned-tool drop zones stay visible",
      changes: [
        ["fix", "Dragging a pinned tool now keeps the source faded and shows a visible insertion line inside the destination chip."],
      ],
    },
    {
      version: "0.26.1",
      date: "2026-08-29",
      title: "Event Log opens from Help",
      changes: [
        ["fix", "Event Log Streamer opens from its Help card again instead of failing on its disabled renderer."],
      ],
    },
    {
      version: "0.26.0",
      date: "2026-08-29",
      title: "Put pinned tools in your order",
      changes: [
        ["new", "Pinned tools can be dragged into a new order in the status bar or the all-pins panel; the order and its Ctrl+number shortcuts persist."],
        ["better", "Alt+arrow moves a focused pin without a mouse."],
      ],
    },
    {
      version: "0.25.9",
      date: "2026-08-29",
      title: "One heading per repair tool",
      changes: [
        ["fix", "GPU, network, Explorer cache, and print spooler repair screens no longer repeat their title inside the page."],
      ],
    },
    {
      version: "0.25.8",
      date: "2026-08-29",
      title: "Audio tools connect",
      changes: [
        ["fix", "Audio Subsystem Bouncer has one title, and it and Sound Device Switcher now link directly to each other."],
      ],
    },
    {
      version: "0.25.7",
      date: "2026-08-29",
      title: "Window bounds identify the real strays",
      changes: [
        ["fix", "Window Bounds Recalibrator no longer mistakes minimized or deliberately small windows for off-screen windows."],
      ],
    },
    {
      version: "0.25.6",
      date: "2026-08-29",
      title: "Help is a command reference",
      changes: [
        ["better", "Help now shows the exact searchable command forms, including Run <project>, Terminal, Pull, filters, rescan, and process termination."],
        ["better", "Project-detail actions are listed separately, without generic search instructions."],
      ],
    },
    {
      version: "0.25.5",
      date: "2026-08-29",
      title: "Help is always in search",
      changes: [
        ["better", "Help always appears in an empty Ctrl+K list, after your latest-used destinations — you do not have to remember to open it first."],
        ["better", "Typing help, guide, docs, or ? also finds Help."],
      ],
    },
    {
      version: "0.25.4",
      date: "2026-08-29",
      title: "Help documents real commands",
      changes: [
        ["better", "Help now lists the complete project action set: Open, Run, Code, Terminal, Pull, Explorer, External shell, and Copy path."],
        ["better", "Removed the generic search tutorial and separated project commands from application commands."],
      ],
    },
    {
      version: "0.25.3",
      date: "2026-08-29",
      title: "Help links to every tool",
      changes: [
        ["better", "Every tool card in Help is now a keyboard-accessible button that opens that tool directly."],
      ],
    },
    {
      version: "0.25.2",
      date: "2026-08-29",
      title: "Repair tools are easier to find",
      changes: [
        ["fix", "Searching for tool or tools now finds each of the nine repair tools as its own result."],
      ],
    },
    {
      version: "0.25.1",
      date: "2026-08-29",
      title: "Help is a tool too",
      changes: [
        ["new", "A searchable and pinnable Help tool explains Ctrl+K and > search, recent destinations, result ranking, keyboard navigation, pins, and Ctrl+1…9 shortcuts."],
        ["new", "Help briefly describes generated project, filter, terminal, rescan, and process-kill commands."],
        ["new", "Help lists every currently available core, Windows, diagnostic, encoding, hashing, time, and format tool in compact groups."],
      ],
    },
    {
      version: "0.25.0",
      date: "2026-08-29",
      title: "System and repairs use their real designs",
      changes: [
        ["better", "System now follows the supplied workspace design with Environment, Lock Inspector, and Log Tail modes in one tool."],
        ["new", "Environment has User and Machine scopes, a variable navigator, numbered PATH diagnostics, a selected-variable inspector, and a findings panel."],
        ["fix", "Event Log Streamer's header and every event row now share exactly one column definition and reserve the scrollbar gutter, so Time, Level, Provider, ID, and Channel stay aligned."],
        ["better", "Every repair tool now uses its supplied selector, service list, device list, cache inventory, print queue, or ordered-step design instead of the generic repair card."],
        ["better", "Audio services, GPUs and monitors, network steps, Explorer caches, and print jobs are read from the machine before their repair action is offered."],
      ],
    },
    {
      version: "0.24.7",
      date: "2026-08-29",
      title: "Event Log Streamer has its inspector",
      changes: [
        ["better", "Event Log Streamer now follows the supplied split design: dense live events on the left and a persistent selected-event inspector on the right."],
        ["new", "Selected events can be inspected as their formatted message or the native XML returned by Windows."],
        ["new", "Regex presets cover unhandled exceptions, Win32 codes, timeouts, access failures, and port collisions."],
        ["better", "Channels, severity levels, pause/resume state, clearing, timestamps, providers, IDs, and channels remain visible while the stream updates."],
      ],
    },
    {
      version: "0.24.6",
      date: "2026-08-29",
      title: "Registry is a registry workspace",
      changes: [
        ["better", "Registry now follows the supplied three-pane design: hives and bookmarks on the left, subkeys and values in the center, and selected-value details on the right."],
        ["better", "Browse has parent navigation, an editable path, folder-style subkeys, and an inline type/value editor instead of browser prompts."],
        ["new", "Change Watch polls the selected key and records created, changed, and deleted values in a timestamped feed."],
        ["fix", "Registry deletion still requires a second click, now in the value detail pane where the affected key and data remain visible."],
      ],
    },
    {
      version: "0.24.5",
      date: "2026-08-29",
      title: "Sound Device Switcher",
      changes: [
        ["better", "The tool that changes your default playback and recording device is now called Sound Device Switcher, so Ctrl+K for \"sound\" finds it."],
      ],
    },
    {
      version: "0.24.4",
      date: "2026-08-29",
      title: "As many UUIDs as you ask for",
      changes: [
        ["better", "UUID generator has an input again: type how many you want (up to 10,000). The old ×10 toggle is gone."],
      ],
    },
    {
      version: "0.24.3",
      date: "2026-08-29",
      title: "Find tools by typing tool",
      changes: [
        ["fix", "Ctrl+K for \"tool\" or \"tools\" lists the tools again — they were matching but ranked under project rows and falling off the list."],
      ],
    },
    {
      version: "0.24.2",
      date: "2026-08-29",
      title: "The repair tools do the repair",
      changes: [
        ["fix", "Default Device Hot-Swapper now lists real playback and recording endpoints inside WinT and assigns the selected one to Console, Multimedia, and Communications instead of opening Sound Settings."],
        ["fix", "Window Bounds Recalibrator now lists genuinely off-screen windows and pulls the selected one into the primary viewport instead of opening Display Settings."],
        ["better", "Adapter and Bluetooth Power-Cycler lists real devices and restarts only the one you select."],
        ["better", "USB Hub Re-enumerator lists present USB devices and restarts the selected device through Plug and Play instead of doing a generic scan."],
      ],
    },
    {
      version: "0.24.1",
      date: "2026-08-29",
      title: "Windows tools fit the window",
      changes: [
        ["fix", "Windows tools no longer cover the search bar or collapse their content area; they fill the space below the toolbar like every other screen."],
        ["fix", "Windows tools now use WinT's real icons instead of showing names such as play_arrow as button text."],
        ["better", "Every Windows tool surface, panel, field, table and log output now follows the active light or dark theme."],
        ["better", "Windows tools share the same header, pin, close, refresh, spacing and control styles as DNS and the utility tools."],
      ],
    },
    {
      version: "0.24.0",
      date: "2026-08-29",
      title: "Windows tools where search can find them",
      changes: [
        ["new", "Event Log Streamer reads and filters live Application, System, and Security events without opening Event Viewer."],
        ["new", "Registry browses real keys and values, with explicit two-step confirmation before deletion."],
        ["new", "System audits user and machine PATH entries and calls out missing folders, duplicates, and unresolved variables."],
        ["new", "Log Tail follows the newest lines in a local text log, with bounded output and text or regular-expression filtering."],
        ["new", "Lock Inspector uses Windows Restart Manager to name the processes holding a file or folder and whether Windows considers them restartable."],
        ["new", "Nine separate allow-listed repair tools cover audio, display, networking, devices, Explorer caches, and stuck print queues, with a second click before disruptive work."],
        ["better", "Every new tool is separately searchable and pinnable, runs off the window thread, and reports its current phase in the status bar."],
      ],
    },
    {
      version: "0.23.12",
      date: "2026-08-29",
      title: "Skip the startup scan when it is still fresh",
      changes: [
        ["better", "Opening the app no longer rescans if the last scan finished within five minutes — the project list comes back immediately. Rescan / F5 still reads the disk."],
      ],
    },
    {
      version: "0.23.11",
      date: "2026-08-29",
      title: "Empty search is latest used only",
      changes: [
        ["better", "An empty Ctrl+K list is only the tools you opened last — not pins, and not Process Explorer or DNS unless you used them."],
      ],
    },
    {
      version: "0.23.10",
      date: "2026-08-29",
      title: "Search leads with what you use",
      changes: [
        ["better", "Ctrl+K no longer dumps the whole util catalog when the box is empty — type to find a tool you have not opened yet."],
        ["fix", "Opening search no longer keeps leftover project-filter text, which was ranking random keyword hits."],
      ],
    },
    {
      version: "0.23.9",
      date: "2026-08-29",
      title: "Download opens Save As",
      changes: [
        ["fix", "Download on a utility tool now opens the real Windows Save As dialog instead of silently doing nothing in the WebView."],
      ],
    },
    {
      version: "0.23.8",
      date: "2026-08-29",
      title: "Huge output becomes a download",
      changes: [
        ["better", "When a utility tool's output is over a million characters, the window no longer tries to paint it — you get a Download .txt button instead, so the UI stays responsive."],
      ],
    },
    {
      version: "0.23.7",
      date: "2026-08-29",
      title: "Big pastes no longer blow the stack",
      changes: [
        ["fix", "Encoding a longer paste as Base64, hex or binary no longer throws \"Maximum call stack size exceeded\" — the old path spread every byte onto the call stack at once."],
      ],
    },
    {
      version: "0.23.6",
      date: "2026-08-29",
      title: "Copy any cell",
      changes: [
        ["better", "Utility tool output can be selected and copied as normal text — the page no longer blocks selection there."],
        ["better", "Row results (Unix time, GUID formats, hashes, and the rest) and JWT-style blocks each have their own copy button on the value."],
      ],
    },
    {
      version: "0.23.5",
      date: "2026-08-29",
      title: "Detect only on Anything",
      changes: [
        ["better", "The detect strip only appears on Anything, and only when it actually recognised what you pasted — other tools and empty inputs stay clean."],
      ],
    },
    {
      version: "0.23.4",
      date: "2026-08-29",
      title: "Tools without the chatter",
      changes: [
        ["better", "Utility tools no longer flash lines like \"Generated a fresh batch\" — the in-tool status strip is gone. Copy, paste, regenerate and the rest just do the thing; only a real clipboard failure shows in the bottom status bar."],
      ],
    },
    {
      version: "0.23.3",
      date: "2026-08-29",
      title: "No empty action on the toolbar",
      changes: [
        ["fix", "Utility tools that have no primary action (HTML repair, Base64, and the rest) no longer show an empty blue button on the right of the toolbar."],
        ["better", "The HMAC key field placeholder says \"signing key\" instead of \"shared secret\"."],
      ],
    },
    {
      version: "0.23.2",
      date: "2026-08-29",
      title: "Tools stay blank until you paste",
      changes: [
        ["better", "Utility tools no longer pre-fill sample text, and the Sample control is gone — paste or type what you have."],
        ["better", "Anything no longer uses the sparkle icon that read as an AI button."],
      ],
    },
    {
      version: "0.23.1",
      date: "2026-08-29",
      title: "The window starts again",
      changes: [
        ["fix", "Opening the app no longer dies before the overview is drawn: the new utility tools were overwriting names the DNS tool still uses, so the shell never finished wiring — search, close, and everything else looked dead."],
      ],
    },
    {
      version: "0.23.0",
      date: "2026-08-29",
      title: "The small tools, pinned like the big ones",
      changes: [
        ["new", "Twenty local utility tools — Base64, URL, HTML entities, hex, binary, SHA-256/512, MD5, HMAC, JWT decode, UUID, GUID formats, Unix time, Windows FILETIME, JSON, XML, YAML, HTML repair, CSV, and an Anything catch-all that sniffs what you pasted."],
        ["new", "Each one is a tool of its own in search and can be pinned to the status bar (Ctrl+1…9), same as DNS and Process Explorer. They share one page: modes, flags, paste/sample/clear, and copy or send the output back into the input."],
        ["new", "Paste a JWT, GUID, timestamp, JSON, XML or base64-looking blob and the tool offers to switch to the matching one, carrying the input with it."],
        ["better", "Nothing in this set leaves the machine — digests and transforms run in the window itself."],
      ],
    },
    {
      version: "0.22.0",
      date: "2026-08-29",
      title: "DNS, and the file that overrules it",
      changes: [
        ["new", "A DNS tool. Ctrl+K, type \"DNS\", Enter — or pin it to the status bar like any other tool. It has no tab at the top of the window and never will."],
        ["new", "Type a name and press Enter: every record type comes back at once — A, AAAA, CNAME, MX, TXT, NS, SOA, SRV and CAA — with real TTLs, the response code and how long it took. Type an address instead and it goes the other way and finds the name."],
        ["new", "The same question is put to your own resolver and to Cloudflare, Google, Quad9 and OpenDNS side by side. When they disagree, the odd one out is marked — which is how you tell a stale cache from a change that has not landed yet."],
        ["new", "Your hosts file, edited safely: a switch per line to comment it out and back, a row to add one, and a delete that can be undone. Nothing touches disk until you press Apply, and every line you have changed is marked until you do."],
        ["new", "Applying takes a copy of the file first, asks Windows for administrator rights only if it has to, and flushes the resolver cache afterwards so the change is actually in force. Restore puts the last copy back."],
        ["new", "When the name you looked up is in your hosts file, the tool says so above the records — that mapping is what your machine will use, whatever DNS says. \"Highlight it\" jumps to the line."],
        ["new", "A name that comes back NXDOMAIN offers to pin itself to 127.0.0.1 in one click."],
        ["new", "The left column fills itself in from the projects you have scanned: every host in their git remotes, .env files and docker-compose files, next to everything your hosts file already has an opinion about. One flat A-to-Z list, one row per name however many places it turns up in."],
        ["better", "Hosts lines that point a real public domain at an address of your own are called out, and so are lines shadowed by an earlier mapping that always wins."],
        ["better", "Flush cache empties the Windows resolver cache and re-runs the lookup, so you can see what changed."],
      ],
    },
    {
      version: "0.21.1",
      date: "2026-08-29",
      title: "Sorting that means it",
      changes: [
        ["fix", "Sorting in the Process Explorer now runs across the whole list: ask for the most memory and the row at the top really is the hungriest process on the machine, not the hungriest one on whichever shelf it happened to sit on."],
        ["fix", "Every row on screen is now measured, so a process that holds no port no longer sinks to the bottom of a sort with nothing to sort it by."],
        ["fix", "The detail pane on the right scrolls again — the process tree and the facts below it were being squashed instead of scrolled past."],
        ["better", "The Dev filter is gone. Your dev servers keep their shelf at the top of the list, so there was never anything to filter down to."],
        ["better", "The \"Listening\" filter is now called \"Ports\", and ordering by port number is gone: the list sorts by CPU or memory, memory first."],
      ],
    },
    {
      version: "0.21.0",
      date: "2026-08-29",
      title: "Tools are found, not filed",
      changes: [
        ["new", "Tools no longer take a tab at the top of the window. The Process Explorer — and every tool added beside it — is found by searching for it: Ctrl+K, type its name, Enter."],
        ["new", "Keep the ones you use: pin a tool and it gets a chip in the status bar, next to Terminal, visible from every screen. Click the chip to open it, the × on the end of it to give the seat back — and if that tool is the one you are looking at, the × closes it too. Ctrl+1 to Ctrl+9 jump straight in."],
        ["new", "Pin from wherever you are standing — the pin beside a row in search, the button in a tool's own header, or the dashed slot that appears in the status bar while an unpinned tool is open."],
        ["better", "With nothing pinned, the status bar shows nothing: the dock appears the first time you pin something and disappears again when you unpin the last one."],
        ["new", "Pin as many as you like. The bar keeps the first four and the rest open upward under \"more\", with their shortcut numbers and a way to unpin."],
        ["better", "The Process Explorer now has a header saying what it is, with the pin and the way back to the overview on the end of it."],
        ["better", "Search knows about tools and destinations, and puts the ones you have pinned at the top of the list."],
        ["better", "The mouse's back button now leaves a tool the way it already left a project's details — one step back to the overview."],
      ],
    },
    {
      version: "0.20.0",
      date: "2026-08-28",
      title: "The port explorer, redrawn",
      changes: [
        ["new", "The Processes screen is now a port explorer: one row per port, sorted into your dev servers, the databases and services you rely on, and the rest of Windows."],
        ["new", "Selecting a port opens a panel for it — what holds it, its process tree, live CPU and memory graphs, and its executable, folder and command line."],
        ["new", "Pin the ports you keep coming back to. They sit along the top with a live CPU trace, and a pin stays put across restarts because it remembers the port, not the process."],
        ["new", "Killing something can now take its whole tree, so a supervisor cannot restart the worker on the way down. The confirmation names every process going with it."],
        ["new", "A port belonging to a project with a run command can be restarted: it is stopped and started again in a terminal."],
        ["new", "CPU, memory and uptime are read every two seconds while the explorer is open, straight from Windows rather than through a process sweep. The reading can be paused."],
        ["new", "The port list can be ordered by port number, CPU or memory, either way up. Ordering by cost keeps itself up to date as the readings come in, and holds still while the pointer is over the list."],
        ["better", "The explorer opens a shell in the terminal dock at the bottom rather than a separate window, so you can type in the folder while still watching the port."],
        ["new", "A port belonging to a scanned project has a `Project` button straight to that project's details."],
      ],
    },
    {
      version: "0.19.11",
      date: "2026-08-28",
      title: "Shift+Home leaves the caret at the start",
      changes: [
        ["fix", "After selecting a command with Shift+Home, Shift+Right now unselects the first letter instead of extending the selection at the other end."],
      ],
    },
    {
      version: "0.19.10",
      date: "2026-08-28",
      title: "Official WinUI template",
      changes: [
        ["better", "The native Windows experiment now uses Microsoft's packaged .NET 10 WinUI template so dotnet run can register and launch it reliably."],
      ],
    },
    {
      version: "0.19.9",
      date: "2026-08-28",
      title: "Diagnosable WinUI startup",
      changes: [
        ["fix", "The WinUI experiment explicitly initializes the Windows App SDK bootstrapper and records otherwise silent startup failures."],
      ],
    },
    {
      version: "0.19.8",
      date: "2026-08-28",
      title: "Native Windows UI experiment",
      changes: [
        ["new", "Added an isolated WinUI 3 smoke test for evaluating native controls, themes, lists and text editing before considering a frontend rewrite."],
      ],
    },
    {
      version: "0.19.7",
      date: "2026-08-28",
      title: "Exact terminal command ranges",
      changes: [
        ["fix", "Shift+Home and Shift+End now construct exact terminal-column ranges instead of relying on Chromium's inconsistent selection extension."],
        ["fix", "Selected-command deletion receives stable range boundaries from keyboard selections."],
      ],
    },
    {
      version: "0.19.6",
      date: "2026-08-28",
      title: "Selection follows the terminal cursor",
      changes: [
        ["fix", "Shift+Home now anchors at the real terminal cursor and selects the complete command prefix instead of extending a stale one-word browser selection."],
        ["fix", "Deleting a terminal selection now consistently operates on the selection anchored at the current command cursor."],
      ],
    },
    {
      version: "0.19.5",
      date: "2026-08-28",
      title: "Delete terminal selections",
      changes: [
        ["fix", "Backspace and Delete now reliably remove selected text from the current terminal command by deleting from the selection's beginning."],
      ],
    },
    {
      version: "0.19.4",
      date: "2026-08-28",
      title: "Manage leftover terminal processes",
      changes: [
        ["new", "Terminal process warnings have their own status field beside the version, opening a process list with Kill and Kill all actions."],
      ],
    },
    {
      version: "0.19.3",
      date: "2026-08-28",
      title: "Editor-style Shift+End",
      changes: [
        ["better", "Shift+End in a terminal selects from the cursor to the end of the current command without including blank terminal padding."],
      ],
    },
    {
      version: "0.19.2",
      date: "2026-08-28",
      title: "Editor-style Shift+Home",
      changes: [
        ["better", "Shift+Home in a terminal selects from the cursor back to the beginning of the current command without including the shell prompt."],
      ],
    },
    {
      version: "0.19.1",
      date: "2026-08-28",
      title: "Reproducible orphan warning test",
      changes: [
        ["new", "Added a safe test fixture and cleanup script for verifying that terminal orphan-process warnings appear after closure."],
      ],
    },
    {
      version: "0.19.0",
      date: "2026-08-28",
      title: "Reliable terminal cleanup warnings",
      changes: [
        ["new", "Terminals close immediately, then WinT checks their former child processes two seconds later and shows a numbered warning beside Terminal when any remain."],
        ["better", "Terminal tabs now close immediately while cleanup checks happen afterward without blocking the interface."],
      ],
    },
    {
      version: "0.18.16",
      date: "2026-08-28",
      title: "Clean process labels",
      changes: [
        ["fix", "Kill-command details now use correctly encoded separators and loading punctuation."],
      ],
    },
    {
      version: "0.18.15",
      date: "2026-08-28",
      title: "Kill search loads on demand",
      changes: [
        ["fix", "Typing kill directly into universal search now loads process results, with visible loading and error states."],
      ],
    },
    {
      version: "0.18.14",
      date: "2026-08-28",
      title: "Clean terminal command row",
      changes: [
        ["fix", "The terminal command icon no longer inherits the black terminal-pane background in the command palette."],
      ],
    },
    {
      version: "0.18.13",
      date: "2026-08-28",
      title: "Kill from the palette",
      changes: [
        ["new", "Ctrl+K can find Kill process commands by process name, PID or port, with the exact PID shown before confirmation."],
        ["fix", "Terminal commands use a transparent theme-native icon that stays clear in light mode."],
      ],
    },
    {
      version: "0.18.12",
      date: "2026-08-28",
      title: "Visible copy confirmation",
      changes: [
        ["better", "A working folder's Copy button briefly changes to a green checkmark after copying."],
      ],
    },
    {
      version: "0.18.11",
      date: "2026-08-28",
      title: "Folder actions stay close",
      changes: [
        ["fix", "Copy and Reveal now sit immediately after the working-folder path instead of being pushed to the far edge of the column."],
      ],
    },
    {
      version: "0.18.10",
      date: "2026-08-28",
      title: "Universal stays universal",
      changes: [
        ["fix", "The top search remains the universal project and command search while Process Explorer keeps its own independent process filter."],
        ["fix", "Project-linked and ordinary working folders now use the exact same flex box, padding and truncation geometry."],
      ],
    },
    {
      version: "0.18.9",
      date: "2026-08-28",
      title: "Folders line up",
      changes: [
        ["fix", "Linked project folders and ordinary working folders now share the same baseline, spacing and right-aligned shortcut positions."],
      ],
    },
    {
      version: "0.18.8",
      date: "2026-08-28",
      title: "Project folder shortcuts",
      changes: [
        ["fix", "Process rows linked to Overview projects now always show Copy and Reveal actions for the project root folder."],
      ],
    },
    {
      version: "0.18.7",
      date: "2026-08-28",
      title: "Folder shortcuts",
      changes: [
        ["new", "Working folders in Process Explorer have compact actions to copy their path or reveal them in Windows Explorer."],
      ],
    },
    {
      version: "0.18.6",
      date: "2026-08-28",
      title: "Back to the project",
      changes: [
        ["new", "A process working inside an Overview project links directly from its Working folder cell to that project's detail view."],
      ],
    },
    {
      version: "0.18.5",
      date: "2026-08-28",
      title: "See the response",
      changes: [
        ["new", "Browser-readable port badges and Local development labels show the HTTP response code WinT received, including errors such as HTTP 500."],
      ],
    },
    {
      version: "0.18.4",
      date: "2026-08-28",
      title: "Development, not Windows",
      changes: [
        ["better", "Local development accepts any valid HTTP response, including failed apps, redirects and error pages, while requiring a matching project, development runtime or known server command."],
        ["fix", "Unrelated Windows services no longer appear in the Local development filter merely because they expose an HTTP endpoint."],
      ],
    },
    {
      version: "0.18.3",
      date: "2026-08-28",
      title: "One definition of local development",
      changes: [
        ["fix", "The Local development filter and highlighted rows now include only localhost services that answered as browser-readable HTTP endpoints."],
      ],
    },
    {
      version: "0.18.2",
      date: "2026-08-28",
      title: "Open what is actually web",
      changes: [
        ["fix", "Open and Copy URL are available only after a localhost port answers with a real HTTP response, so database and other non-web listeners are no longer sent to the browser."],
      ],
    },
    {
      version: "0.18.1",
      date: "2026-08-28",
      title: "Processes in order",
      changes: [
        ["new", "Process Explorer columns can be sorted in either direction by Ports, Process, PID or Working folder."],
      ],
    },
    {
      version: "0.18.0",
      date: "2026-08-28",
      title: "Local development, live",
      changes: [
        ["new", "Processes listening through localhost are highlighted directly in the process table and identified from their command, port and matching Overview project."],
        ["new", "A Local development filter shows only processes with loopback or wildcard TCP listeners."],
      ],
    },
    {
      version: "0.17.0",
      date: "2026-08-28",
      title: "Every process, every port",
      changes: [
        ["new", "The Port Manager is now a combined Process and Port Explorer showing every process, including those without a listening port."],
        ["better", "All TCP listeners and UDP bindings owned by a process are grouped into its single process row."],
      ],
    },
    {
      version: "0.16.1",
      date: "2026-08-28",
      title: "Ports in line",
      changes: [
        ["new", "Port Manager has its own filter field for ports, processes, PIDs, protocols, paths and command lines."],
        ["fix", "The Actions column now stays aligned with every other port-table cell and row divider."],
      ],
    },
    {
      version: "0.16.0",
      date: "2026-08-28",
      title: "Ports under control",
      changes: [
        ["new", "A top-level Port Manager lists system-wide TCP listeners and UDP bindings with their process, PID and working folder."],
        ["new", "Port actions can open localhost, copy its URL, inspect complete process details or terminate the owning process after confirmation."],
        ["better", "Overview and Ports now have persistent navigation beside the contextual search box."],
      ],
    },
    {
      version: "0.15.4",
      date: "2026-08-28",
      title: "Rows in order",
      changes: [
        ["better", "The scan summary now comes before the Stashed and Behind filter row, with the technology filter aligned to that row's right edge."],
      ],
    },
    {
      version: "0.15.3",
      date: "2026-08-28",
      title: "Filters together",
      changes: [
        ["better", "The technology filter now sits at the right of the summary row with the other overview controls."],
      ],
    },
    {
      version: "0.15.2",
      date: "2026-08-28",
      title: "One control row",
      changes: [
        ["better", "The scanned folder and Rescan control now join sorting and view choices in the summary row."],
      ],
    },
    {
      version: "0.15.1",
      date: "2026-08-28",
      title: "Views in their place",
      changes: [
        ["better", "The Cards and Table view switch now sits in the summary row alongside project sorting."],
      ],
    },
    {
      version: "0.15.0",
      date: "2026-08-28",
      title: "A tidier overview",
      changes: [
        ["better", "Project sorting now sits with the scan summary, leaving more room in the main toolbar."],
        ["better", "Scan status shows when the scan happened without reporting how many milliseconds it took."],
      ],
    },
    {
      version: "0.14.0",
      date: "2026-08-28",
      title: "Select with context",
      changes: [
        ["new", "Ctrl+A in an active terminal command selects that command first; press it again to select the terminal's complete history and screen."],
      ],
    },
    {
      version: "0.13.1",
      date: "2026-08-28",
      title: "Word by word",
      changes: [
        ["fix", "Ctrl+Shift+Left now consistently selects the previous word in terminals, including across differently styled text."],
      ],
    },
    {
      version: "0.12.0",
      date: "2026-08-28",
      title: "On top of things",
      changes: [
        ["new", "A popped-out terminal can be pinned above every other window with the pin in its title bar. Handy for watching a build while you work in something else."],
        ["better", "A pinned terminal stays pinned when you dock it and pop it out again."],
      ],
    },
    {
      version: "0.11.6",
      date: "2026-08-28",
      title: "Your call",
      changes: [
        ["new", "WinT now asks before counting anything, and links you straight to the handful of lines that do it. Say no and nothing is ever sent."],
        ["new", "Settings has a switch for it, so you can change your mind whenever you like."],
        ["fix", "The counts that were meant to be sent never actually left the app. They do now - just which screen you opened, nothing about your projects."],
      ],
    },
    {
      version: "0.11.5",
      date: "2026-08-28",
      title: "Read from the start",
      changes: [
        ["fix", "A technology line too long for its column in the table now starts with its name and trails off at the right. A long version - an npm alias such as npm:react-native-tvos@^0.76.9-0 - no longer pushes the name out of the row and leaves the middle of the line showing."],
      ],
    },
    {
      version: "0.11.4",
      date: "2026-08-28",
      title: "One line, one start",
      changes: [
        ["fix", "The table's technology lines lay themselves out inside the button rather than letting the button centre them."],
      ],
    },
    {
      version: "0.11.3",
      date: "2026-08-28",
      title: "One line, one start",
      changes: [
        ["fix", "The table's technology lines lay themselves out inside the button rather than letting the button centre them."],
      ],
    },
    {
      version: "0.11.2",
      date: "2026-08-28",
      title: "Pull without leaving",
      changes: [
        ["new", "Every git project has a Pull button - on the card, in the table, in the detail view and in the command palette - that runs git pull in that folder and says what git answered."],
        ["fix", "The terminal and pull icons are drawn as shapes rather than font glyphs, so neither can come out as a black box."],
        ["fix", "The window no longer draws itself with the previous release's stylesheet and scripts after an update."],
      ],
    },
    {
      version: "0.11.1",
      date: "2026-08-28",
      title: "Type > for commands",
      changes: [
        ["new", "Typing > anywhere in the window opens the command palette, the way Ctrl+K does, and the > stays in the box as the command prefix."],
        ["fix", "The terminal icon is drawn again everywhere it appears - the status bar, project cards, the command palette and settings - instead of the black box the icon font was showing."],
        ["better", "Command palette icons sit straight on the row, with no tinted plate behind them."],
      ],
    },
    {
      version: "0.11.0",
      date: "2026-08-28",
      title: "A picker for your stack",
      changes: [
        ["new", "The tech filter is now a real dropdown: search it, walk it with the arrow keys, and see each technology's kind and how many projects use it."],
        ["better", "Ctrl+K rows lead with an icon for what they do - terminal, run, project, filter or command - instead of a four-letter code."],
      ],
    },
    {
      version: "0.10.2",
      date: "2026-08-28",
      title: "Terminal tab identifiers",
      changes: [
        ["new", "Terminal settings can show shell types as no marker, a colored dot or the current short code badge."],
        ["better", "Popped-out terminals use the same shell marker style and color as docked tabs, including live setting changes."],
      ],
    },
    {
      version: "0.10.1",
      date: "2026-08-28",
      title: "One-click theme choice",
      changes: [
        ["better", "Light and dark mode use the same clear two-button switch as the Cards and Table view choice."],
      ],
    },
    {
      version: "0.10.0",
      date: "2026-08-28",
      title: "Your shell colors",
      changes: [
        ["new", "Terminal settings let every shell type have its own tab-badge color, applied live and remembered."],
        ["better", "Theme and compact overview settings now live under General instead of a separate Appearance section."],
      ],
    },
    {
      version: "0.9.4",
      date: "2026-08-28",
      title: "Know your shell",
      changes: [
        ["better", "Terminal tabs identify their shell with a compact PW7, PS, CMD, GIT, WSL or NU badge; exited terminals still dim and starting terminals still spin."],
      ],
    },
    {
      version: "0.9.3",
      date: "2026-08-28",
      title: "Controls on both sides",
      changes: [
        ["new", "Each terminal pane now has its own New, shell chooser, Pop out and Close controls, acting only on that side."],
        ["better", "The terminal-type chooser uses a tuning icon so the down arrow means only Hide panel."],
      ],
    },
    {
      version: "0.9.2",
      date: "2026-08-28",
      title: "Refresh installed shells",
      changes: [
        ["new", "Terminal settings can rescan installed shells without restarting WinT."],
        ["fix", "The current shell stays normally styled in the tab menu instead of looking unavailable."],
      ],
    },
    {
      version: "0.9.1",
      date: "2026-08-28",
      title: "Cleaner shell menus",
      changes: [
        ["better", "Shell menus keep their short, readable names while still disabling options that are not installed."],
      ],
    },
    {
      version: "0.9.0",
      date: "2026-08-28",
      title: "Use the shells you have",
      changes: [
        ["new", "WinT now discovers installed shells at startup, including PowerShell stable and preview, Windows PowerShell, Command Prompt, Git Bash, WSL and NuShell."],
        ["better", "Unavailable shells are disabled in terminal menus, with a clear dialog if one still fails to launch."],
      ],
    },
    {
      version: "0.8.3",
      date: "2026-08-28",
      title: "Short terminal titles",
      changes: [
        ["better", "A popped-out terminal uses only its folder name in the taskbar and window title, such as wint instead of the full C:\\code\\wint path."],
      ],
    },
    {
      version: "0.8.2",
      date: "2026-08-28",
      title: "Dock where the divider is",
      changes: [
        ["fix", "The left and right terminal docking previews now follow the splitter instead of always dividing the panel in half."],
      ],
    },
    {
      version: "0.8.1",
      date: "2026-08-28",
      title: "A different shell, right here",
      changes: [
        ["new", "Right-click a terminal tab to restart it with PowerShell, Command Prompt, Git Bash or WSL while keeping its folder, pane and tab position."],
      ],
    },
    {
      version: "0.8.0",
      date: "2026-08-28",
      title: "Terminals side by side",
      changes: [
        ["new", "Drag a terminal tab over the panel and drop it on the left or right docking preview to work in two terminals side by side."],
        ["new", "Each side has its own tab strip, and tabs can be dragged directly between the two terminal groups."],
        ["new", "Drag the divider between terminal panes to give either side more room; the split and each terminal's side are restored next time."],
      ],
    },
    {
      version: "0.7.2",
      date: "2026-08-28",
      title: "A redrawn face",
      changes: [
        ["better", "The app icon has been redrawn, and it is cropped to the artwork so it fills the tile edge to edge - on the taskbar, in the window corner, in the installer and on the browser tab."],
      ],
    },
    {
      version: "0.7.1",
      date: "2026-08-28",
      title: "Working, or waiting",
      changes: [
        ["better", "A terminal that is producing output now spins a small marker in place of the cursor instead of flinging the cursor along the line on every frame. The moment the output stops, the ordinary cursor is back - that is the terminal telling you it is waiting for you."],
      ],
    },
    {
      version: "0.7.0",
      date: "2026-08-28",
      title: "Ask before you scan",
      changes: [
        ["new", "A fresh install now asks which folder holds your projects instead of guessing one. Name as many folders as you like before the first scan starts."],
        ["new", "Every folder row - in that question and in the toolbar's folder editor - has a Browse button that opens the Windows folder picker, so a path can be picked as well as typed."],
        ["new", "Settings has a Reset button. It forgets the folders, language, appearance and terminals and starts the app over as if it had just been installed; it takes two clicks, because there is no undo."],
      ],
    },
    {
      version: "0.6.3",
      date: "2026-08-28",
      title: "A face of its own",
      changes: [
        ["better", "WinT has a new app icon, cropped so the artwork fills the tile edge to edge - it shows up on the taskbar, in the window corner, in the installer and on the browser tab."],
      ],
    },
    {
      version: "0.6.2",
      date: "2026-08-28",
      title: "The number always matches the list",
      changes: [
        ["better", "The version this window shows is now the one the build was made with, and a release cannot be packaged unless it appears in this list - so the number on the status bar always has an entry here to explain it."],
      ],
    },
    {
      version: "0.6.1",
      date: "2026-08-27",
      title: "A tidier list",
      changes: [
        ["better", "Every cell in the table view is one line now. A value too long for its column is cut off on the right and the whole of it is on the tooltip, instead of wrapping and leaving rows different heights."],
        ["better", "The tech dropdown lights up while it is filtering, with a small clear button beside it - no hunting for \"All tech\" in a list of a hundred."],
      ],
    },
    {
      version: "0.6.0",
      date: "2026-08-27",
      title: "Record and replay a session",
      changes: [
        ["new", "A terminal session can be captured raw and replayed later, byte for byte, so a build that only fails once can still be looked at afterwards."],
        ["new", "`cargo run --example term_replay` feeds a capture back through the VT parser without opening the window."],
        ["new", "This version button, and the list you are reading."],
        ["new", "Clicking a TODO or FIXME in the detail view opens the code around it, the note's own line picked out."],
        ["better", "The VT parser handles more of what real shells emit: scroll regions, wider colour forms and cursor save/restore."],
        ["better", "Anonymous page counts only - which of the app's screens get used. No project names, no paths, and it can never slow the window down."],
      ],
    },
    {
      version: "0.5.1",
      date: "2026-08-12",
      title: "Eleven languages",
      changes: [
        ["new", "WinT speaks Chinese, Hindi, Spanish, French, Arabic, Bengali, Portuguese, Russian and Indonesian besides English, and follows Windows by default."],
        ["new", "Arabic lays the whole window out right to left, status bar and terminal dock included."],
        ["new", "MSIX packaging for the Microsoft Store."],
        ["better", "Icons come from a bundled Material Symbols font instead of the network, so the window draws the same offline."],
        ["fix", "The language picker on first run no longer let the scan start behind it."],
      ],
    },
    {
      version: "0.5.0",
      date: "2026-08-04",
      title: "Settings, themes and TODOs",
      changes: [
        ["new", "A settings page: default shell, terminal colour scheme, theme, and how much detail the cards carry."],
        ["new", "Light and dark for the window itself, with every terminal recolouring through the same variables."],
        ["new", "The detail view sweeps a project for TODO and FIXME markers and lists them with their file and line."],
        ["better", "Colour changes apply while the picker is still being dragged rather than on close."],
        ["better", "Preferences survive a restart; they live in localStorage."],
      ],
    },
    {
      version: "0.4.1",
      date: "2026-07-23",
      title: "Terminals that leave the window",
      changes: [
        ["new", "A session pops out into its own window and docks back without restarting: the pseudoconsole, the child process and the screen all live in Rust, and a webview is only ever a view onto one."],
        ["new", "Tabs in the dock, one per session, labelled with the project they belong to, draggable to reorder."],
        ["better", "A build still running when you pop the terminal out is still running when it lands."],
        ["fix", "Closing the app kills every session, so no shell outlives the window that owned it."],
      ],
    },
    {
      version: "0.4.0",
      date: "2026-07-16",
      title: "A terminal in the window",
      changes: [
        ["new", "Every project opens a shell in its own folder, in a dock along the bottom. Ctrl+` toggles it."],
        ["new", "Run starts the project in one - `npm run dev`, `cargo run`, `npx expo start`, whatever the folder itself says."],
        ["new", "No terminal dependency: ConPTY through Microsoft's own bindings, plus WinT's own VT parser and screen grid."],
        ["better", "The front end never sees an escape sequence - it receives rows already resolved into coloured runs."],
      ],
    },
    {
      version: "0.3.1",
      date: "2026-07-07",
      title: "Finding things",
      changes: [
        ["new", "Search matches name, group, description, path, branch, remote, tech and port; space-separated terms are ANDed."],
        ["new", "The search box also offers commands - open, run, or start a terminal for a project - so `Ctrl+K` reaches anything."],
        ["new", "A table view beside the cards, with the columns you pick."],
        ["better", "Filter chips carry live counts, and sort buttons for recent, name, changes, running and tech."],
      ],
    },
    {
      version: "0.3.0",
      date: "2026-06-30",
      title: "What it is built with",
      changes: [
        ["new", "Runtime, language, framework, UI, build, data, test and infra tags, each with the version the manifest declares."],
        ["new", "Reads `package.json`, `Cargo.toml`, `tauri.conf.json`, `pyproject.toml`, `requirements.txt`, `go.mod`, `*.csproj`, `pom.xml` and `app.json`."],
        ["new", "Package manager from the lockfile, dependency counts, npm scripts and the project's own version."],
        ["better", "Clicking any tech tag filters the list by it; the dropdown does the same from the toolbar."],
      ],
    },
    {
      version: "0.2.1",
      date: "2026-06-16",
      title: "Never a frozen window",
      changes: [
        ["better", "Projects are inspected across a 12-thread pool, so a few hundred folders scan in a few seconds."],
        ["better", "Results stream in as they arrive instead of landing all at once at the end."],
        ["better", "Rows that are still loading draw as named, shimmering skeletons, so it is obvious which ones are still coming."],
        ["fix", "No command touches disk, `git` or the process table on the thread that draws the window any more."],
      ],
    },
    {
      version: "0.2.0",
      date: "2026-06-09",
      title: "What is actually running",
      changes: [
        ["new", "Which processes belong to a project, and which TCP ports they listen on."],
        ["new", "Each process's real working directory is read out of its PEB, the same route Process Explorer takes, because Windows exposes no API for it."],
        ["better", "A process counts when its cwd, command line or image path is inside the project, or when it descends from one that matched - which catches the worker actually holding the port."],
        ["better", "Shells, editors and coding agents are dropped unless they hold a listening port, so an open terminal does not read as \"running\"."],
      ],
    },
    {
      version: "0.1.0",
      date: "2026-05-28",
      title: "First build",
      changes: [
        ["new", "Point WinT at a folder of projects and see all of them at once."],
        ["new", "Per project: branch and upstream, staged, modified and untracked counts, ahead and behind, conflicts, stashes, the last commit and the 30-day commit count."],
        ["new", "A detail view with the changed-file list and the patch beside it."],
        ["new", "Open a project in VS Code, Explorer or an external shell."],
      ],
    },
  ];

  return { current: releases[0].version, releases };
})();
