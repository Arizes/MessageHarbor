# MessageHarbor

Search your Discord archive locally, find messages similar to ones you select, and export the results. Server moderators can review selected messages and delete them with a bot. For personal messages, including DMs, open the original message in Discord and delete it there.

MessageHarbor is a fork of [Discrub](https://github.com/pratherbytecraft/discrub). It reuses the ZIP reader and message parsers. The default build runs the new archive workspace. The [upstream documentation](UPSTREAM.md) covers the original product and its extension builds. Prather Bytecraft retains its rights under the [original license](LICENSE). This fork does not grant additional rights to the upstream code or trademarks.

## Chrome and Edge extension

[Download MessageHarbor 1.0.0](https://github.com/Arizes/MessageHarbor/releases/download/extension-v1.0.0/MessageHarbor-1.0.0.zip) and extract the ZIP into a folder you will keep.

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the folder containing `manifest.json`.
3. Click MessageHarbor in the browser's Extensions menu. It opens a full tab.
4. Pick **Try the demo**, search for `refund`, then select all matches. Export the selection or choose **Simulate deletion**. The demo only changes fictional data in that tab.

Archive search, **Find similar** and export work without a server or Discord login. The extension does not read Discord tabs, cookies or browsing history. It cannot delete personal DMs. This release installs manually and requires manual updates.

For bot moderation or Laya, follow the local setup below. In the extension, expand **Connect the local service for bots and Laya**. Start the service using the displayed command in place of `npm start`, then click **Connect**. Use only the ID shown by your own MessageHarbor installation. It authorizes that extension to access the configured channel through the local service on port 4174. The bot token stays in the Node process.

To build from source after installing dependencies, run `npm run build:harbor-extension`. Load `dist/MessageHarbor` or share the versioned ZIP in `dist`. Other extension build commands in this repository belong to the original project.

## Run locally

Use Node.js 22 or newer. The inherited dependency tree needs npm's legacy peer resolution. This build skips dependency install scripts, including the Cypress download.

```sh
git clone https://github.com/Arizes/MessageHarbor.git
cd MessageHarbor
npm ci --legacy-peer-deps --ignore-scripts
npm run build
npm start
```

Open the printed address, usually `http://127.0.0.1:4174`. The server binds to loopback. Run it on a trusted computer and keep it off the public internet. Run `npm run dev` while editing the archive UI. The bot and topic search integrations require `npm start`.

## Search and export

1. Open a [Discord data package](https://support.discord.com/hc/en-us/articles/360004957991-Your-Discord-Data-Package) ZIP or a MessageHarbor JSON file. A personal package contains messages you sent. A server export can include other authors.
2. Search for whole words in any order. Every word must match. You can narrow results to one conversation or messages with files. Terms containing symbols also require a literal match, so searching for `C++` excludes messages that only mention `C`.
3. Check messages and choose **Find similar** to rank other messages by shared words. This clears the text search and hides the examples. The conversation and attachment filters still apply. A high rank never selects a message.
4. **Export matches** saves all results across pages. **Export selected** saves only checked rows, including selections on other pages. Changing filters clears selections. JSON exports include attachment URLs, which may expire. They do not include the files themselves.

The browser builds an in-memory index in a worker. Closing the archive clears it. Large archives need enough memory for both the messages and the index. Downloads remain on disk. Keep them private and outside the repository.

**Open in Discord** takes you to the original message if you still have access. Personal account automation can lead to [account termination](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots). This workspace never asks for a user token.

## Server moderation

Use only in a server you moderate. Install your own bot with View Channel and Read Message History. Enable the [Message Content intent](https://docs.discord.com/developers/events/gateway#message-content-intent) to read text and attachments. Deleting other people's messages requires Manage Messages. Set `DISCORD_BOT_TOKEN` in your shell through your secret manager. The CLI reads the bot token from the environment. Keep it out of the browser, command arguments and source files.

### Browser workflow

Set `HARBOR_CHANNEL_ID` to one numeric server text channel ID in the same shell as the bot token, then start or restart `npm start`. The browser never needs the token. Anyone with access to this local service can act as your bot in that channel. Keep it private and stop it when you finish.

1. Choose **Load channel**. The default is 1,000 messages. You can load up to 50,000. Discord returns at most 100 per history request.
2. To remove just your own server posts, enter your Discord user ID in **Author ID**. An empty author filter includes other authors. Search for words or narrow the results by topic. Use **Export matches** to back up every match across pages.
3. Choose **Select all matches**, then uncheck anything you want to keep. **Export selected** saves the exact selection. **Review deletion** checks it against Discord and shows a paginated preview with authors and an estimate of the batch count.
4. Check the scope before typing the confirmation. The server rechecks the selection, submits the requests and checks history again. Use **Stop after current request** to prevent further batches. Closing the tab cannot undo an accepted request. Save the report if a request fails and refresh channel history before retrying. Review expires after 30 minutes.

The browser accepts up to 50,000 rows per review and a 128 MiB request body. Split unusually large selections. The archive, review and downloads use memory. A 50,000-message history full of long posts needs more memory than the short synthetic fixtures.

| Selected messages | History requests | Bulk delete requests | Individual deletes |
| --- | ---: | ---: | ---: |
| 1,000 recent | 10 | 10 | 0 |
| 10,000 recent | 100 | 100 | 0 |
| 50,000 recent | 500 | 500 | 0 |
| 25,000 recent and 25,000 older | 500 | 250 | 25,000 |

These examples assume consecutive messages in one channel. They exclude review, confirmation, verification and retries. Sparse selections may require many more reads. The scale tests simulate Discord responses. They cannot predict real server timing.

### Command line

Replace `CHANNEL_ID` with one numeric server channel ID. This command saves up to the latest 5,000 messages and refuses to overwrite a file. Omit the count for 1,000.

```sh
npm run moderate -- export CHANNEL_ID history.harbor.json 5000
```

Open the file in MessageHarbor. Check the messages you want to remove and click **Export selected**. Use the downloaded file's actual path in both commands below. Full history and **Export matches** files cannot be used for deletion.

```sh
npm run moderate -- review CHANNEL_ID messages.harbor.json
```

Review prints current author IDs, message text and attachment paths. The tool stops if a selected message has disappeared, its text or attachment paths changed, or its channel differs. A message with no visible text or attachments also stops review. The terminal output may contain sensitive information.

```sh
npm run moderate -- delete CHANNEL_ID messages.harbor.json
```

The delete command shows the live messages and asks you to type a phrase containing the count and channel ID. It checks them again after confirmation. Deletion is permanent. Discord can accept some batches before a later request fails. Check the accepted IDs in the log and make a fresh selection before retrying. Messages can still change after the final check. The CLI cannot lock them.

If a request fails, the CLI lists the IDs to check in Discord. A lost response can mean a request succeeded. If there are still unsent rows, the CLI saves them beside the selection in a new `.remaining.harbor.json` file. Open it in MessageHarbor and select the messages again. This file contains private message content. Keep it with your other private exports.

Discord accepts [bulk deletes](https://docs.discord.com/developers/resources/message#bulk-delete-messages) of 2–100 recent messages from one server channel. The tool sends single requests for older messages, messages within a minute of the two-week cutoff and lone messages. It follows [Discord's retry delays](https://docs.discord.com/developers/topics/rate-limits). No classifier can remove these network limits.

## Search options

An inverted index maps words to message positions. The worker intersects the shortest lists first. Searching an archive takes one indexing pass, then repeat queries can skip most messages. JSON export runs in the same worker and writes results in chunks of 1,000 rows to a Blob.

**Find similar** uses a Bernoulli naive Bayes classifier. It treats selected rows as positive examples and the remaining archive as background. It learns words that distinguish the examples and ranks by their log odds. This works best for repeated wording. It can miss paraphrases and can rank unrelated messages with the same vocabulary.

### Optional topic search

Use **Search with Laya** for topics that people describe in different words. Filter by channel, author or keywords first to reduce model time. The worker groups duplicate texts, scores batches of 32, and caches scores for the last topic in memory. **Clear topic** returns to keyword results. The model reads up to the first 4,000 characters per message and may truncate to its token limit. Review suggestions before selecting them. A score never authorizes deletion.

To run the English encoder locally on Windows, run these commands in the repository, then restart MessageHarbor. On macOS or Linux use `.venv/bin/python` in the last two commands.

```sh
python -m venv .venv
.venv/Scripts/python -m pip install "laya==0.7.0"
.venv/Scripts/python scripts/harbor-laya.py --prepare
```

Setup downloads the checkpoint. Subsequent local searches run offline. Set `HARBOR_PYTHON` to the full interpreter path for a different virtual environment.

For hosted inference see [Deploy Laya separately](deploy/laya/README.md). With `LAYA_URL` configured, clicking **Search with Laya** sends the topic and filtered message text to that service. The text itself may contain private information. Use a trusted host and only process data you have permission to send.

On a Windows laptop running other tests, the first topic search across 1,000 distinct short messages took 372 seconds on CPU. The same query took 0.06 seconds from cache. These figures include model startup on the first request. For urgent searches, use the author and keyword filters first. Hosting inference on a GPU may help, but measure it on the hardware you plan to use.

### Model choices

[TypeSafe's Jev API](https://api.typesafe.ai/docs) supports decisions such as choosing a category or assigning a rating. A hosted model would require sending message content to a provider. The local classifier needs no API key, model download or GPU.

Two Apache-2.0 projects stood out in the December 2026 review. Star counts are rounded GitHub snapshots. The authors tested different tasks, and neither result establishes accuracy on Discord messages.

| Project | GitHub stars | What the project reports |
| --- | ---: | --- |
| [Laya](https://github.com/NandhaKishorM/laya) | 36,500 | On 2,000 typed decisions, Laya scored 73.7% after training on 1,200 rows. Jev 1.14 scored 74.7%. Laya is the first candidate to test for local topic labels. |
| [Kev](https://github.com/jaredpalmer/kev) | 11,000 | Offers multiple model sizes and local inference. The authors report that Jev still ranks answers better on their new-source confidence test. Kev is worth testing where a GPU is available. |

MessageHarbor supports Laya as an optional dependency. Kev is a research comparison. Neither model can bypass Discord's request limits.

## Verification

### Live deletion test

Use a private server text channel where the bot can view the channel, read history, send messages and manage messages. Set `DISCORD_BOT_TOKEN` as described above. Replace `CHANNEL_ID` with that channel's numeric ID.

```sh
node scripts/harbor-live.mjs CHANNEL_ID
```

This command posts three temporary messages. It deletes the first and third together, verifies that the middle message survived, then deletes that message individually. Only Discord's [Unknown Message response](https://docs.discord.com/developers/topics/opcodes-and-status-codes#json-json-error-codes) counts as proof of removal. If the test fails, it tries to clean up the messages it created. Check the test channel for leftovers after a network failure or interruption.

### Local checks

Run `npm run test:harbor` for the archive and mocked moderation tests. Run `npm run bench` for the synthetic search benchmark.

On one Windows run with Node 26, 100,000 short synthetic messages took 358 ms to index. Across 100 two-word lookups after five warmups, the median was 0.039 ms and the 95th percentile was 0.128 ms. These timings exclude ZIP parsing, the 60 ms input delay, rendering, export and Discord requests. Real archives vary in length and vocabulary.
