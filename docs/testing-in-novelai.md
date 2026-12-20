# Test NAIPhone scripts in the local sandbox and NovelAI

This guide covers how to test the main script and external apps. Run tests in three stages:

1. Static build check: run `npm run check`.
2. Offline test: run the local sandbox in `sandbox/`.
3. Online test: load each script into a fresh NovelAI story.

`npm run check` verifies syntax, types, regex safety, and size limits. The local sandbox runs the scripts inside QuickJS-WASM Web Workers without NovelAI. The online test verifies live NovelAI behavior inside the real web app.

## Local sandbox (offline test)

The local sandbox mirrors NovelAI's browser script pipeline:

- It parses the `/*--- ... ---*/` YAML header and its `config` entries.
- It strips TypeScript with Sucrase and checks for glued keywords.
- It runs each script inside an isolated QuickJS-WASM Web Worker without browser globals.
- It validates every UI tree with strict schema checks before render.
- It renders all 12 UI parts with `data-partid` attributes and NovelAI-compatible floating-window handles.
- It optionally loads `bridge/NAIPhone-bridge.user.js` for CSS and frame checks.

### Run the local sandbox

- For the browser UI, run `node sandbox/server.mjs` (or `npm.cmd run sandbox` on Windows PowerShell).
- Open `http://127.0.0.1:47322/stories` in a browser.
- Click Load next to the main script or any external app.
- For the headless smoke test, run `node sandbox/test-smoke.mjs`.

The headless smoke test boots the main script and Mapr in QuickJS-WASM. It opens Home and Messenger, validates each UI tree, verifies the messaging handshake, and prints heap usage.

### Wait for the load before you test an app

The phone imports the characters from the lorebook when it opens for the first time in a story. An app that opens before the import ends gets an incomplete character list. For example, Dressr then shows only the Player.

1. Load the lorebook, then the main script, then the app. Wait until each script shows a green dot under "Running Workers".
2. Open the phone, and stay on the home screen.
3. Wait for the message "Loaded from the lorebook: ...". This message appears only on the first start.
4. Open the app, and wait until its character list shows the lorebook characters. Then start the test.

If the list is incomplete, close the phone, open the phone again, and open the app again. A test script must wait for the message and for the list, not for a fixed time.

### Test these offline in the sandbox

- Script boot, Sucrase transpile warnings, QuickJS runtime errors, and QuickJS heap size.
- UI layouts, screen flows, buttons, inputs, modals, back navigation, and `updateParts` redraws.
- Strict UI schema checks for duplicate `id` values, numeric keys, and malformed `style` or `content` fields.
- External app registration and `api.v1.messaging` traffic across separate QuickJS workers.
- Lorebook data reads (such as `Larkfield.lorebook`), including custom `.lorebook` files.
- Storage round-trips (`storage`, `storyStorage`, `historyStorage`, and `tempStorage`), Undo/Redo history snapshots, and simulated story-generation hooks.
- Bridge CSS styling and floating-window frame detection (through the Load Bridge toggle).

## What requires the full online test in NovelAI

The local sandbox cannot replace a real NovelAI story for these items:

- Real LLM generation quality, prompt formatting, and reply cleanup across multiple turns.
- Real NovelAI token budgets, input-allowance refill limits, and real tokenizer edge cases.
- Real image generation through the bridge (Diffusion V4.5/V5 requests, Precise Reference, and Story Painter).
- Live NovelAI React DOM structure, default component styles, theme CSS, and upstream UI validator rules. NovelAI can change these in updates.
- Account-level versus story-level script limits, real permission prompts, and native file-upload dialogs.
- Long sessions in large real stories, and behavior on mobile devices or other browsers.

The online test below uses a fresh story inside NovelAI to check those live parts.

## Rules for each online test

- The user signs in to NovelAI. Claude never types a password.
- Claude tests only in a fresh, empty story. Claude never opens the user's real stories for a test.
- Claude clicks Replace in the "Script Already Exists" dialog. NovelAI keeps the script storage across an upgrade or a downgrade.
- Claude grants the permission requests that NAIPhone shows inside the phone.
- Claude starts a generation only for a clear purpose, and uses as few generations as possible.
- Claude stops the local file server after the test.

## Overview of the flow

1. Build the file to test.
2. Serve the file from a local server.
3. Open NovelAI in the built-in browser, in a fresh story.
4. Put the file on the import input of the User Scripts dialog.
5. Add the script to the story, and replace the old copy.
6. Check the boot message, then test the feature.

## Step 1: build the file

- For the main script, run `npm run join`. This command writes `dist/NAIPhone.full.naiscript`.
- For an external app, use the app file as it is, for example `apps/mapr/NAIPhone-ExtApp-Mapr.naiscript`.

A story-level script can be 4 MB, and NovelAI compiles the script itself. Thus the joined source works for a story test. An account-level script has a 2 MB limit, so an account-level script needs the built (slim) file.

## Step 2: serve the file

The NovelAI page cannot read a file on the disk. Thus Claude runs a small Node server on `127.0.0.1`. The page then fetches the file over HTTP.

The server must send these headers:

- `Access-Control-Allow-Origin: https://novelai.net`, so the NovelAI page can read the answer.
- `Access-Control-Allow-Private-Network: true`, because Chrome blocks a public page from a local address without this header.
- `Cache-Control: no-store`, so each fetch gets the newest file.

The server script (`serve-script.js`):

```js
// Serves a few local files to the NovelAI tab so they can be imported without a file picker.
// Usage: node serve-script.js <port> name=path [name=path ...]   -> GET /<name>
const http = require('http');
const fs = require('fs');
const port = Number(process.argv[2] || 47321);
const files = Object.fromEntries(process.argv.slice(3).map(a => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)]; }));
const cors = {
  'Access-Control-Allow-Origin': 'https://novelai.net',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Cache-Control': 'no-store',
};
http.createServer((req, res) => {
  console.log(new Date().toISOString(), req.method, req.url, req.headers.origin || '');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const file = files[req.url.split('?')[0].slice(1)];
  if (req.method !== 'GET' || !file) { res.writeHead(404, cors); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500, cors); return res.end(String(err)); }
    res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log('serving', files, 'on', port));
```

Claude starts the server as a background task in the repo folder, with one short name for each file:

```
node serve-script.js 47321 main=dist/NAIPhone.full.naiscript mapr=apps/mapr/NAIPhone-ExtApp-Mapr.naiscript maprdata=<path to a test lorebook text>
```

The server serves only the files on its command line, and it listens only on `127.0.0.1`.

## Step 3: open a fresh story

1. Open `https://novelai.net` in the built-in browser.
2. If NovelAI shows a sign-in page, ask the user to sign in.
3. Create a new, empty story.

The user's account-level scripts also run in each story. Thus their console lines can appear next to the NAIPhone lines.

## Step 4: import the file

NovelAI has two file inputs for scripts. The import works only through the input inside the User Scripts dialog. The input on the page itself shows the message "must be imported through the User Scripts modal".

1. Open the Advanced tab of the story.
2. Click "Edit User Scripts". This click opens the User Scripts dialog.
3. Run this code in the page with the JavaScript tool:

```js
await new Promise(r => setTimeout(r, 800));
const inp = document.querySelector('input[type=file][accept*=naiscript]');
let t = null;
for (let k = 0; k < 3 && !t; k++) {
  try { t = await (await fetch('http://127.0.0.1:47321/main')).text(); }
  catch (e) { await new Promise(r => setTimeout(r, 500)); }
}
if (!inp || !t) ({ inp: !!inp, len: t && t.length });
else {
  const dt = new DataTransfer();
  dt.items.add(new File([t], 'NAIPhone.naiscript', { type: 'text/plain' }));
  inp.files = dt.files;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  ({ ok: true, len: t.length });
}
```

The code does these things:

- It fetches the file text from the local server. The first fetch to a local address sometimes fails, so the code tries 3 times.
- It builds a `File` object from the text.
- It puts the `File` object on the file input through a `DataTransfer` object. A page cannot set `input.files` directly from a list, but a `DataTransfer` object gives a valid `FileList`.
- It fires a `change` event. NovelAI then reads the file as if the user picked the file.

If the result shows `inp: false`, the User Scripts dialog is not open. Open the dialog, then run the code again. For an external app, change `/main` to the short name of the app, for example `/mapr`.

## Step 5: add the script to the story

1. Choose "To This Story".
2. If the "Script Already Exists" dialog appears, click Replace. The main script has the id `chat-simulator-v3`, the same id as the copy in the user's account.
3. If the script is new in the story, switch it on: click the dot next to its name. NovelAI adds a new script switched off.
4. Close the User Scripts dialog. An open dialog covers the other buttons, so a later click can fail.

## Step 6: check the boot and test the feature

1. Read the console messages of the page.
2. Look for the line "NAIPhone vX (external app host vY) booted successfully."
3. Look for the "Phone" bar above the Send row.
4. Grant the permission requests that the phone shows.
5. On the first start with lorebook characters, wait for the message "Loaded from the lorebook: ..." before you open an app. See "Wait for the load before you test an app".
6. Test the feature through the phone UI.

The console often shows QuickJS "Aborted" lines. These lines are a known NovelAI behavior and do not mean a NAIPhone error.

## Import lorebook test data

Some apps read data from the lorebook, for example Mapr Map Data entries. Claude writes the test data in a text file in the scratchpad, and serves the file with a short name such as `maprdata`. Then Claude fills a lorebook entry with that text.

1. Open the Lorebook of the story.
2. Create an entry, and give the entry the title or key that the app needs.
3. Run this code in the page:

```js
const txt = await (await fetch('http://127.0.0.1:47321/maprdata')).text();
const t = [...document.querySelectorAll('textarea')]
  .find(x => x.placeholder === 'Type information about the entry here.');
const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
t.focus();
set.call(t, txt);
t.dispatchEvent(new Event('input', { bubbles: true }));
t.blur();
txt.length;
```

The code does these things:

- It finds the text box of the entry by its placeholder text.
- It sets the value through the native `value` setter. NovelAI uses React, and React ignores a plain `t.value = ...` assignment. The native setter plus an `input` event makes React accept the new text.
- It calls `blur()`, so NovelAI saves the entry.

After this step, open the app in the phone. For example, Mapr reads the Map Data entries when the app opens.

## After the test

1. Stop the local server task.
2. Report what passed, what failed, and what the test did not cover.
3. Leave the test stories in the account. The user decides whether to delete them.
