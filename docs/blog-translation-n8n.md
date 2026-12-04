# Blog translation: the n8n workflow

The studio's **Traduire depuis la version française / anglaise** buttons send one version of a post to
an n8n workflow, which translates it with an AI model and answers with the translation. The studio
then fills the other version with it; nothing is saved until the team clicks **Enregistrer le
brouillon**.

## Contract (version 1)

Request: `POST <BLOG_TRANSLATE_URL>`, header `X-Studio-Key: <BLOG_TRANSLATE_KEY>`, JSON body:

```json
{
  "version": 1,
  "site": "vipvisa",
  "from": "fr",
  "to": "en",
  "title": "Guide du visa Schengen",
  "description": "Tout savoir avant de déposer votre dossier.",
  "labels": ["Schengen", "Guide"],
  "content": "<h2>Documents</h2><p>Votre <strong>passeport</strong>…</p><img data-image=\"1\" alt=\"Carte\">"
}
```

Answer: HTTP 200 with JSON (a one-item list is accepted too):

```json
{
  "title": "Schengen visa guide",
  "description": "Everything to know before you apply.",
  "labels": ["Schengen", "Guide"],
  "content": "<h2>Documents</h2><p>Your <strong>passport</strong>…</p><img data-image=\"1\" alt=\"Map\">"
}
```

- `content` is the post's HTML. Images arrive as markers, `<img data-image="N" alt="…">`: the AI never
  sees an image address, and the studio puts each image back from its marker. A marker that does not
  come back is reported to the team ("N image(s) n'ont pas suivi").
- The studio waits 2 minutes at most. 401 / 403 = wrong key, 404 = workflow not active (or wrong
  address), any other error = "a échoué".

## The workflow (4 nodes)

1. **Webhook**
   - HTTP Method: `POST` · Path: `studio-blog-translate`
   - Authentication: **Header Auth**, with a new credential: Name `X-Studio-Key`, Value = a long
     random key (make one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - Respond: **Using 'Respond to Webhook' Node**.
2. **OpenAI → Message a model** (the account the other workflows use)
   - Model: the one you use for the VIP VISA blog workflow, or newer.
   - Output content as JSON: **on**.
   - Message 1, role **System**: the prompt below.
   - Message 2, role **User**: `{{ JSON.stringify($json.body) }}`
3. **Code** (JavaScript), to read the model's answer whatever its shape:

   ````js
   const out = $input.first().json;
   const raw = out.message?.content ?? out.text ?? out;
   const post = typeof raw === "string" ? JSON.parse(raw.replace(/```json|```/g, "").trim()) : raw;
   return [
     {
       json: {
         title: String(post.title ?? ""),
         description: String(post.description ?? ""),
         labels: Array.isArray(post.labels) ? post.labels.map(String) : [],
         content: String(post.content ?? ""),
       },
     },
   ];
   ````

4. **Respond to Webhook**: Respond With **First Incoming Item** (response code 200).

Then **activate** the workflow and copy its **Production URL** (not the Test URL).

### System prompt

```
You translate blog posts of VIP Group's websites (VIP Visa, VIP Destinations, GO Experience:
visas, travel and events, for travellers from Tunisia) between French and English.

You receive a JSON object: from, to, title, description, labels, content (HTML).
Translate title, description, every label, and the visible text of content from "from" to "to".

Rules:
- Keep the HTML exactly: the same tags, in the same order, with the same attributes. Translate only
  the text between tags and the alt attribute of <img> tags.
- Never change, add or remove an <img> tag or its data-image attribute.
- Keep brand names as they are (VIP Visa, VIP Destinations, GO Experience, VIP Group). Keep numbers,
  prices, dates, e-mail addresses and links.
- Write natural, fluent text, as a native writer would. In French, address the reader as "vous".
- The description stays under 160 characters.

Answer with a JSON object only, no other text:
{"title": "...", "description": "...", "labels": ["..."], "content": "..."}
```

## In the studio

Add to the repo's `.env`, then restart the studio:

```
BLOG_TRANSLATE_URL=<the workflow's Production URL>
BLOG_TRANSLATE_KEY=<the same key as in the Header Auth credential>
```

Without both, the translate buttons do not show.
