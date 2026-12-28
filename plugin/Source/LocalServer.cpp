#include "LocalServer.h"
#include <bit>

#if JUCE_WINDOWS
 #define NOMINMAX
 #include <winsock2.h>
#else
 #include <sys/socket.h>
#endif

using namespace juce;

/** Only for the WebSocket handshake, which prescribes SHA-1. Not used for security. */
static String webSocketAccept (const String& key)
{
    const auto text = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toStdString();
    std::vector<uint8> m (text.begin(), text.end());
    m.push_back (0x80);
    while (m.size() % 64 != 56) m.push_back (0);
    for (int i = 7; i >= 0; --i) m.push_back ((uint8) (((uint64) text.size() * 8) >> (i * 8)));

    std::array<uint32, 5> h { 0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0 };
    for (size_t block = 0; block < m.size(); block += 64)
    {
        std::array<uint32, 80> w;
        for (size_t i = 0; i < 16; ++i) w[i] = ByteOrder::bigEndianInt (m.data() + block + i * 4);
        for (size_t i = 16; i < 80; ++i) w[i] = std::rotl (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        auto [a, b, c, d, e] = h;
        for (size_t i = 0; i < 80; ++i)
        {
            const uint32 f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999u : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1u
                           : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdcu : (b ^ c ^ d) + 0xca62c1d6u;
            const uint32 t = std::rotl (a, 5) + f + e + w[i];
            e = d; d = c; c = std::rotl (b, 30); b = a; a = t;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
    }
    for (auto& v : h) v = ByteOrder::swapIfLittleEndian (v);
    return Base64::toBase64 (h.data(), sizeof (h));
}

LocalServer::LocalServer()
{
    token = Uuid().toString() + Uuid().toString();
}

std::vector<char> LocalServer::Request::readAll() const
{
    std::vector<char> data ((size_t) contentLength);
    if (contentLength > 0 && ! read (data.data(), (int) contentLength)) data.clear();
    return data;
}

LocalServer::Response LocalServer::Response::text (int status, const String& s, const String& type)
{
    return { status, type, MemoryBlock (s.toRawUTF8(), s.getNumBytesAsUTF8()), {} };
}

bool LocalServer::start (Handler h, MessageHandler m, UploadHandler u)
{
    handler = std::move (h);
    messageHandler = std::move (m);
    uploadHandler = std::move (u);
    if (! listener.createListener (0, "127.0.0.1")) return false;
    running = true;
    acceptThread = std::thread ([this] { acceptLoop(); });
    return true;
}

void LocalServer::stop()
{
    if (! running.exchange (false)) return;
    acceptThread.join();
    for (auto& c : connections) c.thread.join();
    connections.clear();
    listener.close();
}

String LocalServer::getUrl (const String& extra) const
{
    return "http://127.0.0.1:" + String (listener.getBoundPort()) + "/?token=" + token + extra;
}

void LocalServer::acceptLoop()
{
    while (running)
    {
        std::erase_if (connections, [] (Connection& c)
        {
            if (! c.done) return false;
            c.thread.join();
            return true;
        });

        if (listener.waitUntilReady (true, 200) != 1) continue;
        std::unique_ptr<StreamingSocket> socket (listener.waitForNextConnection());
        if (socket == nullptr) continue;
        auto& c = connections.emplace_back();
        c.socket = std::move (socket);
        c.thread = std::thread ([this, &c] { serve (*c.socket); c.socket->close(); c.done = true; });
    }
}

void LocalServer::serveWebSocket (const Reader& read, const Writer& write, const MessageHandler& take)
{
    std::vector<char> message;
    for (;;)
    {
        uint8 head[2], extended[8], mask[4];
        if (! read (head, 2)) return;
        const bool final = (head[0] & 0x80) != 0;
        const int opcode = head[0] & 0x0f;
        uint64 length = head[1] & 0x7f;
        if (length == 126)      { if (! read (extended, 2)) return; length = ByteOrder::bigEndianShort (extended); }
        else if (length == 127) { if (! read (extended, 8)) return; length = ByteOrder::bigEndianInt64 (extended); }

        // Only what a browser sends us: masked data in one or more fragments. Close, ping and the rest end it.
        if ((head[1] & 0x80) == 0 || opcode > 2 || length > (128u << 20) || message.size() + length > (128u << 20) || ! read (mask, 4)) return;

        const auto offset = message.size();
        message.resize (offset + (size_t) length);
        auto* d = message.data() + offset;
        if (! read (d, (size_t) length)) return;

        uint64 wide;
        std::memcpy (&wide, mask, 4);
        std::memcpy (reinterpret_cast<char*> (&wide) + 4, mask, 4);
        size_t i = 0;
        for (; i + 8 <= length; i += 8)
        {
            uint64 v;
            std::memcpy (&v, d + i, 8);
            v ^= wide;
            std::memcpy (d + i, &v, 8);
        }
        for (; i < length; ++i) d[i] = (char) (d[i] ^ (char) mask[i & 3]);

        if (final)
        {
            const uint8 reply[] { 0x82, 1, (uint8) (take (std::exchange (message, {})) ? 1 : 0) };
            if (! write (reply, sizeof (reply))) return;
        }
    }
}

/** Clips can be larger than memory, and browsers only want the piece they are about to show. */
bool LocalServer::sendFile (const Response& response, const String& range, bool keepAlive, const Writer& write)
{
    FileInputStream in (response.file);
    const auto size = in.getTotalLength();
    int64 from = 0, to = size - 1;
    const bool part = range.startsWith ("bytes=") && ! range.containsChar (',');
    if (part)
    {
        const auto first = range.fromFirstOccurrenceOf ("=", false, false).upToFirstOccurrenceOf ("-", false, false).trim(), last = range.fromFirstOccurrenceOf ("-", false, false).trim();
        if (first.isEmpty()) from = jmax ((int64) 0, size - last.getLargeIntValue());
        else { from = first.getLargeIntValue(); if (last.isNotEmpty()) to = jmin (to, last.getLargeIntValue()); }
    }
    const bool ok = in.openedOk() && from >= 0 && from <= to && in.setPosition (from);
    String header;
    header << "HTTP/1.1 " << (! ok ? "416 Range Not Satisfiable" : part ? "206 Partial Content" : "200 OK") << "\r\nContent-Type: " << response.type
           << "\r\nContent-Length: " << (ok ? to - from + 1 : (int64) 0) << "\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: "
           << (keepAlive ? "keep-alive" : "close");
    if (part) header << "\r\nContent-Range: bytes " << (ok ? String (from) + "-" + String (to) : String ("*")) << "/" << size;
    header << "\r\n\r\n";
    if (! write (header.toRawUTF8(), header.getNumBytesAsUTF8())) return false;

    HeapBlock<char> chunk (1 << 18);
    for (auto left = ok ? to - from + 1 : (int64) 0; left > 0;)
    {
        const int n = in.read (chunk, (int) jmin (left, (int64) 1 << 18));
        if (n <= 0 || ! write (chunk, (size_t) n)) return false;
        left -= n;
    }
    return true;
}

void LocalServer::serve (StreamingSocket& socket)
{
    // Video frames are megabytes each. A deep receive buffer saves a round trip per 64 KB.
    const int bufferSize = 4 << 20;
    setsockopt (socket.getRawSocketHandle(), SOL_SOCKET, SO_RCVBUF, reinterpret_cast<const char*> (&bufferSize), sizeof (bufferSize));

    std::vector<char> buffer (1 << 16);
    size_t start = 0, end = 0;     // unread bytes

    const auto fill = [&] (char* dest, int max) -> int
    {
        while (running)
        {
            const int ready = socket.waitUntilReady (true, 200);
            if (ready < 0) return -1;
            if (ready == 1) { const int n = socket.read (dest, max, false); return n > 0 ? n : -1; }
        }
        return -1;
    };

    const auto send = [&] (const void* data, size_t size)
    {
        auto* p = static_cast<const char*> (data);
        while (size > 0)
        {
            if (! running) return false;
            const int ready = socket.waitUntilReady (false, 200);
            if (ready < 0) return false;
            if (ready == 0) continue;
            const int n = socket.write (p, (int) jmin (size, (size_t) 1 << 18));
            if (n <= 0) return false;
            p += n; size -= (size_t) n;
        }
        return true;
    };

    const auto readExact = [&] (void* dest, size_t n)
    {
        auto* d = static_cast<char*> (dest);
        while (n > 0)
        {
            size_t got = jmin (n, end - start);
            if (got > 0)
            {
                std::memcpy (d, buffer.data() + start, got);
                start += got;
            }
            else
            {
                const int r = fill (d, (int) jmin (n, (size_t) 1 << 20));
                if (r < 0) return false;
                got = (size_t) r;
            }
            d += got; n -= got;
        }
        return true;
    };

    while (running)
    {
        // Header block
        String head;
        for (;;)
        {
            const std::string_view view (buffer.data() + start, end - start);
            if (const auto p = view.find ("\r\n\r\n"); p != std::string_view::npos)
            {
                head = String::fromUTF8 (view.data(), (int) p);
                start += p + 4;
                break;
            }
            if (start > 0) { std::memmove (buffer.data(), buffer.data() + start, end - start); end -= start; start = 0; }
            if (end == buffer.size()) return;   // absurdly long header
            const int n = fill (buffer.data() + end, (int) (buffer.size() - end));
            if (n < 0) return;
            end += (size_t) n;
        }

        const auto lines = StringArray::fromLines (head);
        const auto first = StringArray::fromTokens (lines[0], " ", {});
        if (first.size() < 2) return;

        Request request;
        String givenToken, socketKey;
        request.method = first[0];
        request.path = first[1].upToFirstOccurrenceOf ("?", false, false);
        for (auto& pair : StringArray::fromTokens (first[1].fromFirstOccurrenceOf ("?", false, false), "&", {}))
            request.query.set (pair.upToFirstOccurrenceOf ("=", false, false), URL::removeEscapeChars (pair.fromFirstOccurrenceOf ("=", false, false)));
        for (int i = 1; i < lines.size(); ++i)
        {
            const auto name = lines[i].upToFirstOccurrenceOf (":", false, false).trim(), value = lines[i].fromFirstOccurrenceOf (":", false, false).trim();
            if (name.equalsIgnoreCase ("content-length")) request.contentLength = value.getLargeIntValue();
            if (name.equalsIgnoreCase ("x-vizual-token")) givenToken = value;
            if (name.equalsIgnoreCase ("sec-websocket-key")) socketKey = value;
            if (name.equalsIgnoreCase ("range")) request.range = value;
        }

        auto remaining = request.contentLength;
        request.read = [&] (void* dest, int n)
        {
            if (n < 0 || n > remaining) return false;
            remaining -= n;
            return readExact (dest, (size_t) n);
        };

        // Browsers cannot add headers to a WebSocket request, so here the token is in the query.
        const bool uploads = request.path == "/api/upload" && uploadHandler != nullptr;
        if ((request.path == "/api/socket" || uploads) && socketKey.isNotEmpty() && request.query["token"] == token)
        {
            const auto accept = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                                + webSocketAccept (socketKey) + "\r\n\r\n";
            if (send (accept.toRawUTF8(), accept.getNumBytesAsUTF8()))
                serveWebSocket (readExact, send, uploads ? MessageHandler ([this, id = request.query["id"]] (std::vector<char> piece) { return uploadHandler (id, piece); }) : messageHandler);
            return;
        }

        // Neither can a <video> element, which reads a stored clip by itself.
        if (request.path == "/api/media" && request.method == "GET" && givenToken.isEmpty()) givenToken = request.query["token"];

        Response response;
        if (request.contentLength < 0 || request.contentLength > (int64) 4096 << 20)
            response = Response::text (413, "{}");
        else if (request.path.startsWith ("/api/") && givenToken != token)
            response = Response::text (403, "{}");
        else
            response = handler (request);

        const bool keepAlive = remaining == 0;   // an unread body would be parsed as the next request
        if (response.file != File())
        {
            if (! sendFile (response, request.range, keepAlive, send) || ! keepAlive) return;
            continue;
        }
        String header;
        header << "HTTP/1.1 " << response.status << (response.status == 200 ? " OK" : " Error") << "\r\nContent-Type: " << response.type
               << "\r\nContent-Length: " << (int64) response.body.getSize() << "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: "
               << (keepAlive ? "keep-alive" : "close") << "\r\n\r\n";
        // One write: a separate small body would wait ~40 ms for the client's delayed ACK (Nagle).
        response.body.insert (header.toRawUTF8(), header.getNumBytesAsUTF8(), 0);
        if (! send (response.body.getData(), response.body.getSize()) || ! keepAlive) return;
    }
}
