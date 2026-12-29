#include "FFmpeg.h"
#include <map>
#include <mutex>

#if JUCE_WINDOWS
 #define NOMINMAX
 #define WIN32_LEAN_AND_MEAN
 #include <windows.h>
#else
 #include <cerrno>
 #include <csignal>
 #include <fcntl.h>
 #include <spawn.h>
 #include <sys/wait.h>
 #include <unistd.h>
 extern char** environ;
#endif

using namespace juce;

#if JUCE_WINDOWS
static String quoteArg (const String& a)
{
    // CommandLineToArgvW rules: backslashes only matter before a quote.
    String out ("\"");
    int slashes = 0;
    for (auto p = a.getCharPointer(); ! p.isEmpty(); ++p)
    {
        const auto c = *p;
        if (c == '\\') { ++slashes; continue; }
        out << String::repeatedString ("\\", c == '"' ? slashes * 2 + 1 : slashes) << String::charToString (c);
        slashes = 0;
    }
    return out + String::repeatedString ("\\", slashes * 2) + "\"";
}

bool PipeProcess::start (const StringArray& args, const File& log)
{
    kill();
    SECURITY_ATTRIBUTES inherit { sizeof (SECURITY_ATTRIBUTES), nullptr, TRUE };
    HANDLE readEnd = nullptr, writeEnd = nullptr;
    if (! CreatePipe (&readEnd, &writeEnd, &inherit, 4 << 20)) return false;
    SetHandleInformation (writeEnd, HANDLE_FLAG_INHERIT, 0);

    HANDLE logHandle = CreateFileW (log.getFullPathName().toWideCharPointer(), GENERIC_WRITE, FILE_SHARE_READ,
                                    &inherit, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (logHandle == INVALID_HANDLE_VALUE) { CloseHandle (readEnd); CloseHandle (writeEnd); return false; }

    // Inherit only our two handles: a DAW has plenty of others that must not leak into the child.
    HANDLE handles[] { readEnd, logHandle };
    SIZE_T size = 0;
    InitializeProcThreadAttributeList (nullptr, 1, 0, &size);
    HeapBlock<char> storage (size);
    auto* attributes = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST> (storage.get());
    InitializeProcThreadAttributeList (attributes, 1, 0, &size);
    UpdateProcThreadAttribute (attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, sizeof (handles), nullptr, nullptr);

    STARTUPINFOEXW si {};
    si.StartupInfo.cb = sizeof (si);
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = readEnd;
    si.StartupInfo.hStdOutput = si.StartupInfo.hStdError = logHandle;
    si.lpAttributeList = attributes;

    StringArray quoted;
    for (auto& a : args) quoted.add (quoteArg (a));
    auto command = quoted.joinIntoString (" ");
    PROCESS_INFORMATION pi {};
    const bool ok = CreateProcessW (nullptr, const_cast<wchar_t*> (command.toWideCharPointer()), nullptr, nullptr, TRUE,
                                    CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &si.StartupInfo, &pi) != 0;
    DeleteProcThreadAttributeList (attributes);
    CloseHandle (readEnd);
    CloseHandle (logHandle);
    if (! ok) { CloseHandle (writeEnd); return false; }
    CloseHandle (pi.hThread);
    process = pi.hProcess;
    stdinPipe = writeEnd;
    return true;
}

bool PipeProcess::write (const void* data, size_t n)
{
    auto* p = static_cast<const char*> (data);
    while (n > 0)
    {
        DWORD done = 0;
        if (stdinPipe == nullptr || ! WriteFile (stdinPipe, p, (DWORD) jmin (n, (size_t) 1 << 22), &done, nullptr)) return false;
        p += done; n -= done;
    }
    return true;
}

void PipeProcess::closeStdin()
{
    if (stdinPipe != nullptr) CloseHandle (std::exchange (stdinPipe, nullptr));
}

int PipeProcess::wait (int timeoutMs, const std::function<bool()>& cancelled)
{
    closeStdin();
    if (process == nullptr) return -1;
    const auto end = Time::getMillisecondCounterHiRes() + timeoutMs;
    while (WaitForSingleObject (process, 50) == WAIT_TIMEOUT)
        if (Time::getMillisecondCounterHiRes() > end || (cancelled && cancelled())) { kill(); return -1; }
    DWORD code = 1;
    GetExitCodeProcess (process, &code);
    CloseHandle (std::exchange (process, nullptr));
    return (int) code;
}

void PipeProcess::kill()
{
    closeStdin();
    if (process == nullptr) return;
    TerminateProcess (process, 1);
    WaitForSingleObject (process, 2000);
    CloseHandle (std::exchange (process, nullptr));
}
#else
bool PipeProcess::start (const StringArray& args, const File& log)
{
    kill();
    int fds[2];
    if (pipe (fds) != 0) return false;
    fcntl (fds[1], F_SETFD, FD_CLOEXEC);
   #if JUCE_MAC
    fcntl (fds[1], F_SETNOSIGPIPE, 1);   // a dead FFmpeg must give an error, not kill the DAW
   #endif

    posix_spawn_file_actions_t actions;
    posix_spawn_file_actions_init (&actions);
    posix_spawn_file_actions_adddup2 (&actions, fds[0], 0);
    posix_spawn_file_actions_addopen (&actions, 1, log.getFullPathName().toRawUTF8(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
    posix_spawn_file_actions_adddup2 (&actions, 1, 2);
    posix_spawn_file_actions_addclose (&actions, fds[0]);

    std::vector<char*> argv;
    for (auto& a : args) argv.push_back (const_cast<char*> (a.toRawUTF8()));
    argv.push_back (nullptr);
    pid_t pid = -1;
    const int result = posix_spawn (&pid, argv[0], &actions, nullptr, argv.data(), environ);
    posix_spawn_file_actions_destroy (&actions);
    close (fds[0]);
    if (result != 0) { close (fds[1]); return false; }
    process = pid;
    stdinPipe = fds[1];
    return true;
}

bool PipeProcess::write (const void* data, size_t n)
{
    auto* p = static_cast<const char*> (data);
    while (n > 0)
    {
        const auto done = stdinPipe < 0 ? -1 : ::write (stdinPipe, p, n);
        if (done < 0 && stdinPipe >= 0 && errno == EINTR) continue;
        if (done <= 0) return false;
        p += done; n -= (size_t) done;
    }
    return true;
}

void PipeProcess::closeStdin()
{
    if (stdinPipe >= 0) close (std::exchange (stdinPipe, -1));
}

int PipeProcess::wait (int timeoutMs, const std::function<bool()>& cancelled)
{
    closeStdin();
    if (process < 0) return -1;
    const auto end = Time::getMillisecondCounterHiRes() + timeoutMs;
    int status = 0;
    while (waitpid (process, &status, WNOHANG) == 0)
    {
        if (Time::getMillisecondCounterHiRes() > end || (cancelled && cancelled())) { kill(); return -1; }
        Thread::sleep (20);
    }
    process = -1;
    return WIFEXITED (status) ? WEXITSTATUS (status) : -1;
}

void PipeProcess::kill()
{
    closeStdin();
    if (process < 0) return;
    ::kill (process, SIGKILL);
    waitpid (process, nullptr, 0);
    process = -1;
}
#endif

//==============================================================================
namespace ffmpeg
{
File locate (const File& override)
{
   #if JUCE_WINDOWS
    const String name ("ffmpeg.exe"), separator (";");
   #else
    const String name ("ffmpeg"), separator (":");
   #endif

    Array<File> candidates { override,
                             File (SystemStats::getEnvironmentVariable ("VIZUAL11_FFMPEG", {})),
                             File::getSpecialLocation (File::currentExecutableFile).getSiblingFile (name),
                             File::getSpecialLocation (File::userApplicationDataDirectory).getChildFile ("Vizual11").getChildFile (name) };
   #if JUCE_WINDOWS
    // A DAW started before FFmpeg was installed has a stale PATH, so check winget's folder directly.
    const auto winget = File::getSpecialLocation (File::windowsLocalAppData).getChildFile ("Microsoft/WinGet");
    candidates.add (winget.getChildFile ("Links").getChildFile (name));
    for (auto& package : winget.getChildFile ("Packages").findChildFiles (File::findDirectories, false, "*FFmpeg*"))
        candidates.addArray (package.findChildFiles (File::findFiles, true, name));
   #else
   #if JUCE_MAC
    candidates.add (File ("/Library/Application Support/Vizual11").getChildFile (name));     // from the installer
   #endif
    // Apps launched from Finder do not see the shell's PATH.
    for (auto* dir : { "/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin" })
        candidates.add (File (dir).getChildFile (name));
   #endif
    for (auto& dir : StringArray::fromTokens (SystemStats::getEnvironmentVariable ("PATH", {}), separator, "\""))
        if (File::isAbsolutePath (dir.unquoted()))
            candidates.add (File (dir.unquoted()).getChildFile (name));

    for (auto& c : candidates)
        if (c.existsAsFile()) return c;
    return {};
}

String logTail (const File& log)
{
    auto lines = StringArray::fromLines (log.loadFileAsString().trim());
    lines.removeEmptyStrings();
    if (lines.size() > 4) lines.removeRange (0, lines.size() - 4);
    return lines.joinIntoString ("\n");
}

bool run (const File& exe, const StringArray& args, String& error, const std::function<bool()>& cancelled)
{
    TemporaryFile log (".log");
    StringArray all { exe.getFullPathName(), "-hide_banner", "-loglevel", "error", "-y" };
    all.addArray (args);
    PipeProcess p;
    if (! p.start (all, log.getFile())) { error = "Could not start FFmpeg"; return false; }
    if (p.wait (30 * 60 * 1000, cancelled) == 0) return true;
    error = logTail (log.getFile());
    return false;
}

bool makePlayable (const File& exe, const File& from, const File& to, std::atomic<float>& progress, const std::function<bool()>& cancelled)
{
    // Without an output FFmpeg only says what it sees: "Duration: 00:01:02.50, start: …", and the kind of colours.
    TemporaryFile seen (".log"), report (".txt"), made (to);
    PipeProcess look;
    if (! look.start ({ exe.getFullPathName(), "-hide_banner", "-i", from.getFullPathName() }, seen.getFile())) return false;
    look.wait (20000, cancelled);
    const auto about = seen.getFile().loadFileAsString();
    const auto length = StringArray::fromTokens (about.fromFirstOccurrenceOf ("Duration: ", false, false).upToFirstOccurrenceOf (",", false, false), ":", {});
    const double seconds = length.size() == 3 ? length[0].getDoubleValue() * 3600 + length[1].getDoubleValue() * 60 + length[2].getDoubleValue() : 0;
    const auto watch = [&]
    {
        FileInputStream in (report.getFile());
        if (seconds > 0 && in.openedOk())
        {
            in.setPosition (jmax ((int64) 0, in.getTotalLength() - 600));
            progress = jlimit (0.0f, 0.99f, (float) ((double) in.readEntireStreamAsString().fromLastOccurrenceOf ("out_time_us=", false, false).getLargeIntValue() / 1.0e6 / seconds));
        }
        return cancelled && cancelled();
    };

    // Phones and cameras may record more brightness than a screen shows. Where FFmpeg was built without the filter for that, colours stay a little pale.
    const String size ("scale='trunc(min(iw,3840)/2)*2':-2,format=yuv420p"), tones ("zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,");
    const auto encoder = encoderArgs (chooseEncoder (exe, "auto", cancelled), true);
    for (auto& filter : about.contains ("arib-std-b67") || about.contains ("smpte2084") ? StringArray { tones + size, size } : StringArray { size })
    {
        StringArray args { "-progress", report.getFile().getFullPathName(), "-i", from.getFullPathName(), "-map", "0:v:0", "-map", "0:a:0?", "-vf", filter };
        args.addArray (encoder);
        args.addArray (StringArray { "-g", "15", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", made.getFile().getFullPathName() });
        String error;
        if (run (exe, args, error, watch)) return made.overwriteTargetFileWithTemporary();
        if (cancelled && cancelled()) break;
    }
    return false;
}

String chooseEncoder (const File& exe, const String& requested, const std::function<bool()>& cancelled)
{
    if (requested.isNotEmpty() && requested != "auto") return requested;

    static std::mutex mutex;
    static std::map<String, String> cache;
    const std::scoped_lock lock (mutex);
    if (auto it = cache.find (exe.getFullPathName()); it != cache.end()) return it->second;

   #if JUCE_MAC
    const StringArray candidates { "h264_videotoolbox", "libx264" };
   #else
    const StringArray candidates { "h264_nvenc", "h264_qsv", "h264_amf", "libx264" };
   #endif

    // Being listed by FFmpeg says nothing about the GPU or driver, and some integrated GPUs are slower
    // than x264. So time two seconds of 1080p60: take the first hardware encoder with room to spare
    // (it leaves the CPU to the DAW), or failing that whatever was fastest.
    String best ("libx264");
    double bestTime = 1.0e9;
    for (auto& encoder : candidates)
    {
        StringArray args { "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=60:d=2,format=nv12" };
        args.addArray (encoderArgs (encoder, true));
        args.addArray (StringArray { "-f", "null", "-" });
        String ignored;
        const auto start = Time::getMillisecondCounterHiRes();
        const bool works = run (exe, args, ignored, cancelled);
        const auto elapsed = Time::getMillisecondCounterHiRes() - start;
        if (cancelled && cancelled()) return "libx264";
        if (works && elapsed < bestTime) { best = encoder; bestTime = elapsed; }
        if (works && elapsed < 1000.0) break;
    }
    return cache[exe.getFullPathName()] = best;
}

StringArray encoderArgs (const String& e, bool realtime)
{
    if (e == "h264_nvenc")        return { "-c:v", e, "-preset", realtime ? "p4" : "p6", "-rc", "vbr", "-cq", "19", "-b:v", "0" };
    if (e == "h264_videotoolbox")
    {
        StringArray a { "-c:v", e, "-allow_sw", "1", "-realtime", realtime ? "1" : "0" };
       #if JUCE_ARM
        a.addArray (StringArray { "-q:v", "65" });
       #else
        a.addArray (StringArray { "-b:v", "24M" });     // Intel Macs cannot aim for a quality
       #endif
        return a;
    }
    if (e == "h264_qsv")          return { "-c:v", e, "-global_quality", "20" };
    if (e == "h264_amf")          return { "-c:v", e, "-quality", "quality", "-rc", "cqp", "-qp_i", "18", "-qp_p", "20" };
    // Veryfast at 14 looks like medium at 16 (VMAF 96.2 and 97.0), in files a sixth larger, and takes less than half as long. Without a
    // hardware encoder this is what a render waits for.
    return { "-c:v", "libx264", "-preset", "veryfast", "-crf", realtime ? "17" : "14" };
}
}
