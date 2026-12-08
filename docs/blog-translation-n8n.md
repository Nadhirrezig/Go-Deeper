# Blog translation: the n8n workflow

The studio's **Traduire** button translates one version of a post into the other language through
an n8n workflow that translates **one text at a time**. The studio sends each field in its own
call, all at once: the title, the description, the labels (together, as "a, b, c") and the
content. It then fills the other version with the answers and saves the post (a draft stays a
draft; an online version shows the translation on its site only after **Publier…**).

## Contract

Each call: `POST <BLOG_TRANSLATE_URL>`, header `X-Studio-Key: <BLOG_TRANSLATE_KEY>`,
JSON body:

```json
{ "text": "Guide du visa Schengen", "from": "fr", "to": "en" }
```

Answer: HTTP 200 with JSON. The studio reads any of these shapes:

```json
{ "language": "english", "output": "Schengen visa guide" }
```

```json
[{ "output": { "language": "english", "output": "Schengen visa guide" } }]
```

(also `{ "output": { … } }` and `[{ "language": …, "output": … }]`).

- `language`: `english` or `french` (also `en`, `fr`, `anglais`, `français`). When it is not the
  language asked for (`to`), the studio still fills the field but tells the team to check it ("À
  vérifier : le titre (peut-être pas dans la bonne langue)").
- `output`: the translated text. A first line "Detected language: …" is removed.
- The content is HTML. Its images arrive as markers, `<img data-image="N" alt="…">`: the AI never
  sees an image address, and the studio puts each image back from its marker. A marker that does
  not come back is reported ("1 image(s) n'ont pas suivi").
- The layout blocks ("Image + texte", "Deux photos") arrive the same way, as `<div data-block="N">`
  around their text, `<figure>` and `<figcaption>`: their settings stay in the studio. A block whose
  marker does not come back is reported ("1 bloc(s) de mise en page n’ont pas suivi").
- The studio waits 2 minutes at most per call. 401 / 403 = wrong key, 404 = workflow not active
  (or wrong address), any other error = "a échoué (code)".

## The workflow (as built: Webhook → AI Agent → Respond with JSON)

1. **Webhook:** POST, path `translate`, Authentication **Header Auth** (credential Name
   `X-Studio-Key`, Value = the key), Respond **Using 'Respond to Webhook' Node**.
2. **AI Agent:** prompt (user message) `{{ $json.body.text }}`, with an **OpenAI Chat Model** and a
   **JSON Output Parser** (example `{"language": "english", "output": "The translated text"}`).
3. **Respond with JSON:** `{{ JSON.stringify({ language: $json.output.language, output: $json.output.output }) }}`.

Then **activate** the workflow and use its **Production URL** (not the Test URL).

### Two improvements to make in the AI Agent

**1. Give it the direction** instead of letting it guess the language (a short title such as "Visa
Schengen" is easy to misjudge). Start the System Message with an expression (`=` mode):

```
Translate the text you receive into {{ $json.body.to === 'en' ? 'English' : 'French' }}.
```

**2. Protect the HTML and the images.** Add these rules to the System Message:

```
- The text may be HTML. Keep every tag exactly as it is, in the same order, with the same
  attributes. Translate only the text between tags and the alt attribute of <img> tags.
- Never change, add or remove an <img> tag or its data-image attribute, nor a <div> tag or its
  data-block attribute.
- Keep brand names as they are: VIP Visa, VIP Destinations, GO Experience, VIP Group. Keep numbers,
  prices, dates, e-mail addresses and links.
- A list of labels separated by commas stays a list separated by commas.
- In French, address the reader as "vous".
```

## In the studio

Add to the repo's `.env`, then restart the studio:

```
BLOG_TRANSLATE_URL=<the workflow's Production URL>
BLOG_TRANSLATE_KEY=<the Value of the Header Auth credential>
```

The Header Auth credential's **Name** must be `X-Studio-Key` (the header the studio sends; a name
with dashes, since some servers drop headers named with underscores). Without the URL and the key,
the translate buttons do not show.
