// A line of short facts, such as "2010–2012  ·  3 of 4 in your library  ·  1 watched".

/** A longer fact may break, because it could be wider than a phone. */
const LONGEST = 28;

/** Joins the facts. On a narrow screen the line breaks between two facts and not inside one. */
export const factLine = (facts: readonly (string | number | false | null | undefined)[]) =>
  facts.filter(Boolean).map((fact) => {
    const text = String(fact);
    return text.length > LONGEST ? text : text.replaceAll(" ", "\u00a0");
  }).join("  ·  ");
