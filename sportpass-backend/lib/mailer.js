const tls = require("tls");
const crypto = require("crypto");

/*
 * Sends email through an SMTP server over SSL (port 465), using only
 * Node's built-in modules. Works with Gmail and an App Password.
 *
 * Settings in .env (on the server):
 *   SMTP_USER   the sender address, e.g. sportpass.cec@gmail.com
 *   SMTP_PASS   its App Password (Google Account > Security > App passwords)
 *   SMTP_HOST   optional, default smtp.gmail.com
 *   SMTP_PORT   optional, default 465
 *   MAIL_FROM   optional, the address shown as the sender (default SMTP_USER)
 */

function config() {
  return {
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT) || 465,
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.MAIL_FROM || process.env.SMTP_USER || "",
  };
}

function isConfigured() {
  const c = config();
  return Boolean(c.user && c.pass && c.from);
}

const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64");
const cleanAddress = (a) => String(a || "").replace(/[<>\r\n\s]/g, "");

function buildMessage({ from, to, subject, text }) {
  const body = b64(text).replace(/.{1,76}/g, "$&\r\n");
  return [
    `From: "SPORTPASS" <${from}>`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@sportpass>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}

/**
 * sendMail({ to, bcc, subject, text }) -> Promise
 * `to` is one address (or empty when only bcc is used); `bcc` is a list.
 */
function sendMail({ to = "", bcc = [], subject, text }) {
  const c = config();
  if (!isConfigured()) return Promise.reject(new Error("Email is not set up on the server."));

  const recipients = [to, ...bcc].map(cleanAddress).filter(Boolean);
  if (recipients.length === 0) return Promise.reject(new Error("No recipients."));
  const message = buildMessage({
    from: cleanAddress(c.from),
    to: to ? cleanAddress(to) : "undisclosed-recipients:;",
    subject,
    text,
  });

  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: c.host, port: c.port, servername: c.host });
    let buffer = "";
    let waiting = null;
    let done = false;

    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      err ? reject(err) : resolve({ accepted: recipients.length });
    };
    const timer = setTimeout(() => finish(new Error("The email server did not answer in time.")), 30000);

    socket.setEncoding("utf8");
    socket.on("error", (err) => finish(err));
    socket.on("data", (chunk) => {
      buffer += chunk;
      // A reply is complete when a line has a code followed by a space.
      const lines = buffer.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        const m = /^(\d{3}) /.exec(lines[i]);
        if (m) {
          const reply = lines.slice(0, i + 1).join("\n");
          buffer = lines.slice(i + 1).join("\r\n");
          const w = waiting;
          waiting = null;
          if (w) w(Number(m[1]), reply);
          return;
        }
      }
    });

    const expect = (codes) =>
      new Promise((ok, fail) => {
        waiting = (code, reply) =>
          codes.includes(code) ? ok(reply) : fail(new Error(`Email server said: ${reply.slice(0, 200)}`));
      });
    const send = (line, codes) => {
      const p = expect(codes);
      socket.write(line + "\r\n");
      return p;
    };

    (async () => {
      try {
        await expect([220]);
        await send("EHLO sportpass", [250]);
        await send("AUTH LOGIN", [334]);
        await send(b64(c.user), [334]);
        await send(b64(c.pass), [235]);
        await send(`MAIL FROM:<${cleanAddress(c.from)}>`, [250]);
        for (const r of recipients) await send(`RCPT TO:<${r}>`, [250, 251]);
        await send("DATA", [354]);
        await send(message + "\r\n.", [250]);
        socket.write("QUIT\r\n");
        finish();
      } catch (err) {
        finish(err);
      }
    })();
  });
}

module.exports = { isConfigured, sendMail };
