// Runs JavaScript inside the app's WebView on the emulator (Chrome DevTools protocol over adb).
const [, , expr] = process.argv;
const list = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = list.find(p => p.type === 'page' && /ylc-fwd-pocket|localhost/.test(p.url)) || list[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
const out = await new Promise(ok => {
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) ok(d.result); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
});
console.log(JSON.stringify(out.result?.value ?? out.exceptionDetails?.text ?? out));
ws.close();
