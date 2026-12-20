// SPDX-License-Identifier: AGPL-3.0-only
// Cliente WebSocket RFC6455 minimo (sem dependencias) para Node < 22 (ex.: nodejs-mobile 18).
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 32 * 1024 * 1024;

class WsMessageEvent extends Event {
    constructor(type, data) {
        super(type);
        this.data = data;
    }
}

class WsCloseEvent extends Event {
    constructor(type, code, reason, wasClean) {
        super(type);
        this.code = code;
        this.reason = reason;
        this.wasClean = wasClean;
    }
}

class WsErrorEvent extends Event {
    constructor(type, error) {
        super(type);
        this.error = error;
        this.message = error?.message || String(error);
    }
}

/**
 * Cliente WebSocket compativel com a API do navegador (subconjunto usado pelo bot).
 */
export class NodeWebSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    /**
     * @param {string|URL} url ws:// ou wss://
     * @param {string|string[]|{headers?: object, protocols?: string|string[]}} [arg2] protocolos ou opcoes
     */
    constructor(url, arg2) {
        super();
        let headers = {};
        let protocols = [];
        if (typeof arg2 === 'string') protocols = [arg2];
        else if (Array.isArray(arg2)) protocols = arg2;
        else if (arg2 && typeof arg2 === 'object') {
            headers = arg2.headers || {};
            if (typeof arg2.protocols === 'string') protocols = [arg2.protocols];
            else if (Array.isArray(arg2.protocols)) protocols = arg2.protocols;
        }
        const parsed = new URL(String(url));
        if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
        else if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
        if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
            throw new SyntaxError(`URL WebSocket invalida: ${url}`);
        }
        this.url = parsed.href;
        this.readyState = 0;
        this.protocol = '';
        this.extensions = '';
        this.binaryType = 'arraybuffer';
        this.bufferedAmount = 0;
        this.onopen = null;
        this.onmessage = null;
        this.onclose = null;
        this.onerror = null;
        this._socket = null;
        this._buf = Buffer.alloc(0);
        this._frag = null;
        this._closeSent = false;
        this._closeReceived = false;
        this._closeEmitted = false;
        this._closeTimer = null;
        this._closeInfo = { code: 1006, reason: '' };
        this._connect(parsed, headers, protocols);
    }

    _connect(parsed, headers, protocols) {
        const secure = parsed.protocol === 'wss:';
        const key = randomBytes(16).toString('base64');
        const reqHeaders = {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': key,
        };
        if (protocols.length) reqHeaders['Sec-WebSocket-Protocol'] = protocols.join(', ');
        for (const [k, v] of Object.entries(headers || {})) {
            if (v !== undefined && v !== null) reqHeaders[k] = String(v);
        }
        const lib = secure ? https : http;
        const req = lib.request({
            hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
            port: parsed.port || (secure ? 443 : 80),
            path: `${parsed.pathname || '/'}${parsed.search || ''}`,
            method: 'GET',
            headers: reqHeaders,
            agent: false,
        });
        this._req = req;
        const fail = (err) => {
            if (this.readyState === 3) return;
            this._closeInfo = { code: 1006, reason: '' };
            this._emit('error', new WsErrorEvent('error', err));
            this._finalize(false);
        };
        req.on('error', fail);
        req.on('response', (res) => {
            res.resume();
            fail(new Error(`Resposta inesperada do servidor: ${res.statusCode}`));
        });
        req.on('upgrade', (res, socket, head) => {
            const expected = createHash('sha1').update(key + GUID).digest('base64');
            if (String(res.headers['sec-websocket-accept'] || '') !== expected) {
                socket.destroy();
                fail(new Error('Sec-WebSocket-Accept invalido'));
                return;
            }
            this._socket = socket;
            this.protocol = String(res.headers['sec-websocket-protocol'] || '');
            this.extensions = String(res.headers['sec-websocket-extensions'] || '');
            socket.setNoDelay?.(true);
            socket.on('data', (chunk) => this._onData(chunk));
            socket.on('error', (err) => fail(err));
            socket.on('close', () => this._finalize(this._closeSent && this._closeReceived));
            socket.on('end', () => socket.end());
            this.readyState = 1;
            this._emit('open', new Event('open'));
            if (head?.length) this._onData(head);
        });
        req.end();
    }

    _emit(type, ev) {
        const handler = this[`on${type}`];
        try {
            if (typeof handler === 'function') handler.call(this, ev);
        } catch {
            // handlers do usuario nao derrubam o parser
        }
        this.dispatchEvent(ev);
    }

    _finalize(clean) {
        if (this._closeEmitted) return;
        this._closeEmitted = true;
        if (this._closeTimer) {
            clearTimeout(this._closeTimer);
            this._closeTimer = null;
        }
        this.readyState = 3;
        this._emit('close', new WsCloseEvent('close', this._closeInfo.code, this._closeInfo.reason, !!clean));
    }

    _onData(chunk) {
        this._buf = this._buf.length ? Buffer.concat([this._buf, chunk]) : chunk;
        for (;;) {
            const b = this._buf;
            if (b.length < 2) return;
            const fin = (b[0] & 0x80) !== 0;
            if ((b[0] & 0x70) !== 0) return this._protocolError(1002, 'Bits RSV invalidos');
            const opcode = b[0] & 0x0f;
            const masked = (b[1] & 0x80) !== 0;
            let len = b[1] & 0x7f;
            let off = 2;
            if (len === 126) {
                if (b.length < 4) return;
                len = b.readUInt16BE(2);
                off = 4;
            } else if (len === 127) {
                if (b.length < 10) return;
                const big = b.readBigUInt64BE(2);
                if (big > BigInt(MAX_PAYLOAD)) return this._protocolError(1009, 'Mensagem grande demais');
                len = Number(big);
                off = 10;
            }
            if (len > MAX_PAYLOAD) return this._protocolError(1009, 'Mensagem grande demais');
            let mask = null;
            if (masked) {
                if (b.length < off + 4) return;
                mask = b.subarray(off, off + 4);
                off += 4;
            }
            if (b.length < off + len) return;
            let payload = Buffer.from(b.subarray(off, off + len));
            if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
            const nextOff = off + len;
            if (nextOff >= b.length) {
                this._buf = Buffer.alloc(0);
            } else {
                const rem = b.length - nextOff;
                const tail = b.subarray(nextOff);
                this._buf = (b.buffer.byteLength > rem * 4 && b.buffer.byteLength > 4096) ? Buffer.from(tail) : tail;
            }
            if (!this._handleFrame(fin, opcode, payload)) return;
        }
    }

    _handleFrame(fin, opcode, payload) {
        if (opcode >= 0x8) {
            if (!fin || payload.length > 125) { this._protocolError(1002, 'Frame de controle invalido'); return false; }
            if (opcode === 0x9) {
                this._sendFrame(0xa, payload);
            } else if (opcode === 0x8) {
                this._closeReceived = true;
                let code = 1005;
                let reason = '';
                if (payload.length >= 2) {
                    code = payload.readUInt16BE(0);
                    reason = payload.subarray(2).toString('utf8');
                }
                this._closeInfo = { code, reason };
                if (!this._closeSent) {
                    this._closeSent = true;
                    this._sendFrame(0x8, payload.length >= 2 ? payload.subarray(0, 2) : Buffer.alloc(0));
                }
                this.readyState = 2;
                this._socket?.end();
                return false;
            }
            return true;
        }
        if (opcode === 0x0) {
            if (!this._frag) { this._protocolError(1002, 'Continuacao inesperada'); return false; }
            if (this._frag.totalBytes + payload.length > MAX_PAYLOAD) {
                this._protocolError(1009, 'Mensagem grande demais');
                return false;
            }
            this._frag.totalBytes += payload.length;
            this._frag.chunks.push(payload);
        } else if (opcode === 0x1 || opcode === 0x2) {
            if (this._frag) { this._protocolError(1002, 'Frame de dados inesperado'); return false; }
            this._frag = { opcode, chunks: [payload], totalBytes: payload.length };
        } else {
            this._protocolError(1002, 'Opcode invalido');
            return false;
        }
        if (fin) {
            const { opcode: op, chunks } = this._frag;
            this._frag = null;
            const full = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
            let data;
            if (op === 0x1) data = full.toString('utf8');
            else if (this.binaryType === 'arraybuffer') data = full.buffer.slice(full.byteOffset, full.byteOffset + full.length);
            else data = full;
            if (this.readyState === 1) this._emit('message', new WsMessageEvent('message', data));
        }
        return true;
    }

    _protocolError(code, reason) {
        this._emit('error', new WsErrorEvent('error', new Error(reason)));
        this.close(code, reason);
        this._socket?.destroy();
    }

    _sendFrame(opcode, payload) {
        const sock = this._socket;
        if (!sock || sock.destroyed || !sock.writable) return;
        const len = payload.length;
        let header;
        if (len < 126) {
            header = Buffer.alloc(2);
            header[1] = 0x80 | len;
        } else if (len < 65536) {
            header = Buffer.alloc(4);
            header[1] = 0x80 | 126;
            header.writeUInt16BE(len, 2);
        } else {
            header = Buffer.alloc(10);
            header[1] = 0x80 | 127;
            header.writeBigUInt64BE(BigInt(len), 2);
        }
        header[0] = 0x80 | opcode;
        const mask = randomBytes(4);
        const body = Buffer.alloc(len);
        for (let i = 0; i < len; i++) body[i] = payload[i] ^ mask[i & 3];
        sock.write(Buffer.concat([header, mask, body]));
    }

    send(data) {
        if (this.readyState === 0) throw new Error('InvalidStateError: WebSocket ainda conectando');
        if (this.readyState !== 1) return;
        if (typeof data === 'string') this._sendFrame(0x1, Buffer.from(data, 'utf8'));
        else if (data instanceof ArrayBuffer) this._sendFrame(0x2, Buffer.from(data));
        else if (ArrayBuffer.isView(data)) this._sendFrame(0x2, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
        else this._sendFrame(0x1, Buffer.from(String(data), 'utf8'));
    }

    close(code = 1000, reason = '') {
        if (this.readyState === 2 || this.readyState === 3) return;
        if (this.readyState === 0) {
            this._closeInfo = { code: 1006, reason: '' };
            this.readyState = 3;
            this._req?.destroy();
            this._finalize(false);
            return;
        }
        this.readyState = 2;
        this._closeSent = true;
        this._closeInfo = { code, reason };
        let r = Buffer.from(String(reason), 'utf8');
        if (r.length > 123) {
            let end = 123;
            while (end > 0 && (r[end] & 0xc0) === 0x80) end -= 1;
            r = r.subarray(0, end);
        }
        const payload = Buffer.alloc(2 + r.length);
        payload.writeUInt16BE(code, 0);
        r.copy(payload, 2);
        this._sendFrame(0x8, payload);
        if (this._closeTimer) clearTimeout(this._closeTimer);
        this._closeTimer = setTimeout(() => this._socket?.destroy(), 3000);
        this._closeTimer.unref?.();
    }

    addEventListener(type, listener, options) {
        super.addEventListener(type, listener, options);
    }
}

/**
 * Instala globalThis.WebSocket apenas se ausente (Node < 22).
 * @returns {boolean} true se instalou o polyfill.
 */
export function installWebSocketPolyfill() {
    if (typeof globalThis.WebSocket === 'function') return false;
    globalThis.WebSocket = NodeWebSocket;
    return true;
}
