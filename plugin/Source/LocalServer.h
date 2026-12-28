#pragma once
#include <juce_core/juce_core.h>
#include <list>
#include <mutex>
#include <thread>

/** Minimal HTTP/1.1 server bound to 127.0.0.1. It serves the UI and takes the bulk data
    (video frames, logos, tracks) that JUCE's JSON bridge is too slow for.

    Everything under /api needs the random per-instance token, sent as a custom header. Other
    web pages do not know the token, and could not send the header without CORS approval. */
class LocalServer
{
public:
    struct Request
    {
        juce::String method, path, range;
        juce::StringPairArray query;
        juce::int64 contentLength = 0;
        std::function<bool (void*, int)> read;      // reads exactly n bytes of the body
        std::vector<char> readAll() const;
    };

    struct Response
    {
        int status = 200;
        juce::String type = "application/json";
        juce::MemoryBlock body;
        juce::File file {};         // sent from disk instead of the body, or only the part of it the browser asks for
        static Response text (int status, const juce::String& s, const juce::String& type = "application/json");
    };

    using Handler = std::function<Response (const Request&)>;
    /** Gets each binary message sent to /api/socket. The result is returned to the page as one byte. */
    using MessageHandler = std::function<bool (std::vector<char>)>;
    /** Gets the pieces of a file, in order, sent to /api/upload?id=… A request can name the finished file by that id.
        The web view on Windows shows every request to its app first, body and all, which is slow and stops at 512 MB. A socket goes straight through. */
    using UploadHandler = std::function<bool (const juce::String& id, const std::vector<char>& piece)>;

    LocalServer();
    ~LocalServer() { stop(); }

    /** All handlers run on connection threads. */
    bool start (Handler, MessageHandler, UploadHandler = {});
    void stop();
    juce::String getUrl (const juce::String& extraQuery) const;

private:
    struct Connection { std::unique_ptr<juce::StreamingSocket> socket; std::thread thread; std::atomic<bool> done { false }; };
    void acceptLoop();
    void serve (juce::StreamingSocket&);
    using Reader = std::function<bool (void*, size_t)>;
    using Writer = std::function<bool (const void*, size_t)>;
    static void serveWebSocket (const Reader&, const Writer&, const MessageHandler&);
    static bool sendFile (const Response&, const juce::String& range, bool keepAlive, const Writer&);

    juce::StreamingSocket listener;
    std::thread acceptThread;
    std::atomic<bool> running { false };
    std::list<Connection> connections;      // only touched by the accept thread, then by stop()
    Handler handler;
    MessageHandler messageHandler;
    UploadHandler uploadHandler;
    juce::String token;
};
