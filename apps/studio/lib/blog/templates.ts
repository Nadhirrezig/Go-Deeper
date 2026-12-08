import type { BlogLocale, BlogSite } from "@vipgroup/shared";
import { IMAGE_TEXT, PHOTOS, type PhotoSide } from "./block-markup";
import { HINT_ATTRIBUTE } from "./hints";

/**
 * The starting templates of a new post (D4), picked in the gallery of « Nouvel article ». A
 * template opens the editor with both versions (French and English) filled: the section titles
 * as text, and the parts to write (paragraphs, list items, the text of an "Image + texte") empty,
 * each with a grey hint (hints.ts); photo blocks waiting for their photos; grey examples in the
 * empty title, description and labels. The hints are saved with the draft, never put online.
 *
 * The text is written as the editor writes it (its own HTML), so a version nobody wrote in reads
 * exactly as its template (the editor does not save it, see blog-editor.tsx). No "<", ">", "&" or
 * '"' in the texts: browsers do not all write them the same way.
 */

/** What a template puts in one version. */
export interface TemplateVersion {
  /** Grey examples in the empty title, description and labels. */
  hints: { title: string; description: string; labels: string };
  /** The text: section titles, and empty parts with their hints. */
  content: string;
}

export const BLOG_TEMPLATE_IDS = ["guide-visa", "recit-de-voyage", "evenement"] as const;
export type BlogTemplateId = (typeof BLOG_TEMPLATE_IDS)[number];

export interface BlogTemplate {
  /** In the address: /blogs/new?modele=<id>. */
  id: BlogTemplateId;
  name: string;
  /** One line under its name, in the gallery. */
  summary: string;
  /** The site it is made for (it can still change until a photo is added). */
  site: BlogSite;
  versions: Record<BlogLocale, TemplateVersion>;
}

/** "Page blanche" in the address: an empty post. */
export const BLANK_TEMPLATE = "vierge";

const hinted = (tag: "p" | "h3", hint: string) => `<${tag} ${HINT_ATTRIBUTE}="${hint}"></${tag}>`;

/** The pieces a template is made of. */
const part = {
  title: (text: string) => `<h2>${text}</h2>`,
  question: (hint: string) => hinted("h3", hint),
  text: (hint: string) => hinted("p", hint),
  bullets: (hint: string) => `<ul><li>${hinted("p", hint)}</li></ul>`,
  steps: (hint: string) => `<ol><li>${hinted("p", hint)}</li></ol>`,
  imageText: (side: PhotoSide, hint: string) =>
    `<div data-block="${IMAGE_TEXT}" data-side="${side}"><div>${hinted("p", hint)}</div><figure></figure></div>`,
  photos: () => `<div data-block="${PHOTOS}"><figure></figure><figure></figure></div>`,
};

export const BLOG_TEMPLATES: readonly BlogTemplate[] = [
  {
    id: "guide-visa",
    name: "Guide visa",
    summary: "Les démarches pas à pas : documents, étapes, délais et frais, questions fréquentes.",
    site: "vipvisa",
    versions: {
      fr: {
        hints: {
          title: "Ex. : Visa Schengen depuis la Tunisie : le guide complet",
          description: "En une ou deux phrases : quel visa, pour qui, et ce que le guide explique.",
          labels: "Ex. : Visa, Schengen, Guide",
        },
        content: [
          part.text(
            "Une introduction en quelques lignes : à quoi sert ce visa et ce que le lecteur va apprendre.",
          ),
          part.title("Qui doit faire la demande ?"),
          part.text("Les voyageurs concernés, ceux qui en sont dispensés, les cas particuliers."),
          part.title("Les documents à fournir"),
          part.bullets("Un document par ligne : passeport, photos, justificatifs…"),
          part.title("Les étapes de la demande"),
          part.steps("Une étape par ligne, dans l’ordre : rendez-vous, dépôt du dossier, suivi…"),
          part.title("Délais et frais"),
          part.text("Le délai habituel, les frais de visa et de service, les moyens de paiement."),
          part.imageText(
            "right",
            "Le conseil de VIP Visa pour réussir sa demande, à côté d’une photo.",
          ),
          part.title("Questions fréquentes"),
          part.question("Une question que vos clients posent souvent ?"),
          part.text("La réponse, en quelques lignes."),
        ].join(""),
      },
      en: {
        hints: {
          title: "E.g. Schengen visa from Tunisia: the complete guide",
          description:
            "In one or two sentences: which visa, who it is for, and what the guide explains.",
          labels: "E.g. Visa, Schengen, Guide",
        },
        content: [
          part.text(
            "An introduction in a few lines: what this visa is for and what the reader will learn.",
          ),
          part.title("Who needs to apply?"),
          part.text("The travellers concerned, those who are exempt, special cases."),
          part.title("Documents required"),
          part.bullets("One document per line: passport, photos, supporting documents…"),
          part.title("How to apply, step by step"),
          part.steps("One step per line, in order: appointment, application, follow-up…"),
          part.title("Processing time and fees"),
          part.text("The usual processing time, visa and service fees, how to pay."),
          part.imageText("right", "VIP Visa’s tip for a successful application, beside a photo."),
          part.title("Frequently asked questions"),
          part.question("A question your clients often ask?"),
          part.text("The answer, in a few lines."),
        ].join(""),
      },
    },
  },
  {
    id: "recit-de-voyage",
    name: "Récit de voyage",
    summary:
      "Un voyage raconté jour après jour, en photos, avec les coups de cœur et les infos utiles.",
    site: "goexperience",
    versions: {
      fr: {
        hints: {
          title: "Ex. : Cinq jours à Istanbul, entre bazars et Bosphore",
          description:
            "Donnez envie en une ou deux phrases : la destination, l’ambiance, ce que l’on va découvrir.",
          labels: "Ex. : Voyage, Turquie, Récit",
        },
        content: [
          part.text("Ouvrez sur un moment fort du voyage pour plonger le lecteur dans l’ambiance."),
          part.title("Jour après jour"),
          part.imageText(
            "left",
            "Le premier jour : où vous étiez, ce que vous avez vu, une anecdote.",
          ),
          part.imageText(
            "right",
            "La suite du voyage : une visite, une rencontre, un repas mémorable.",
          ),
          part.title("Nos coups de cœur"),
          part.bullets("Un lieu, un plat ou une expérience par ligne."),
          part.photos(),
          part.title("Infos pratiques"),
          part.text(
            "Meilleure saison, budget, transport, formalités : ce qu’il faut savoir avant de partir.",
          ),
          part.title("Partir avec GO Experience"),
          part.text("Invitez le lecteur à vivre ce voyage : l’offre, les dates, comment réserver."),
        ].join(""),
      },
      en: {
        hints: {
          title: "E.g. Five days in Istanbul, between bazaars and the Bosphorus",
          description:
            "Make readers want to go, in one or two sentences: the destination, the mood, what they will discover.",
          labels: "E.g. Travel, Turkey, Story",
        },
        content: [
          part.text("Open with a highlight of the trip to draw the reader in."),
          part.title("Day by day"),
          part.imageText("left", "The first day: where you were, what you saw, an anecdote."),
          part.imageText("right", "The rest of the trip: a visit, a meeting, a memorable meal."),
          part.title("Our favourites"),
          part.bullets("One place, dish or experience per line."),
          part.photos(),
          part.title("Practical information"),
          part.text("Best season, budget, transport, formalities: what to know before you go."),
          part.title("Travel with GO Experience"),
          part.text("Invite the reader to live this trip: the offer, the dates, how to book."),
        ].join(""),
      },
    },
  },
  {
    id: "evenement",
    name: "Événement",
    summary:
      "Un salon, un voyage de groupe, une soirée : le programme, les temps forts, les infos.",
    site: "vipdestinations",
    versions: {
      fr: {
        hints: {
          title: "Ex. : Salon du tourisme de Paris : nos temps forts",
          description:
            "L’événement en une ou deux phrases : quoi, où, quand, et pourquoi il compte.",
          labels: "Ex. : Événement, Salon, Paris",
        },
        content: [
          part.text("Présentez l’événement : son nom, la date, le lieu, ce qui le rend unique."),
          part.title("Au programme"),
          part.bullets("Un temps fort par ligne : conférences, visites, soirée…"),
          part.imageText(
            "right",
            "Racontez un moment marquant, à côté d’une photo de l’événement.",
          ),
          part.title("En images"),
          part.photos(),
          part.title("Infos pratiques"),
          part.text("Dates, lieu, accès, inscription ou billetterie."),
        ].join(""),
      },
      en: {
        hints: {
          title: "E.g. Paris Tourism Fair: our highlights",
          description: "The event in one or two sentences: what, where, when, and why it matters.",
          labels: "E.g. Event, Fair, Paris",
        },
        content: [
          part.text("Introduce the event: its name, the date, the place, what makes it unique."),
          part.title("On the programme"),
          part.bullets("One highlight per line: talks, visits, evening event…"),
          part.imageText("right", "Tell a standout moment, beside a photo of the event."),
          part.title("In pictures"),
          part.photos(),
          part.title("Practical information"),
          part.text("Dates, venue, access, registration or tickets."),
        ].join(""),
      },
    },
  },
];

/** The template an address names (`?modele=`), if any. */
export function findBlogTemplate(id: unknown): BlogTemplate | undefined {
  return BLOG_TEMPLATES.find((template) => template.id === id);
}
