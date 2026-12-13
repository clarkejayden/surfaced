/**
 * The start page's clarifying questions (beUI Approval Card). After the
 * lookup, ask only what it couldn't settle: which match is theirs (when there
 * are several), then what kind of place it is (when the Maps category doesn't
 * say). Nothing to ask: the check starts straight away.
 */
import { useState } from "react";
import { ApprovalCard, type ApprovalCardAnswers, type ApprovalCardQuestion } from "@/components/agents/approval-card";
import type { Lookup, LookupCandidate } from "../../src/pipeline/lookup.js";
import type { ProfileId } from "../../src/pipeline/profiles.js";

export interface Choice {
  business: string;
  website?: string;
  profile: ProfileId;
}

const KINDS: Array<{ value: ProfileId; label: string; description: string }> = [
  { value: "restaurant", label: "Restaurant or bar", description: "We ask what diners ask: date night, groups, late night, quick lunch." },
  { value: "experience", label: "Experience or attraction", description: "We ask what groups ask: things to do, team building, birthdays, date ideas." },
];

const NONE = "__none__";

/** The choice when there's nothing to ask, else null. */
export function settled(l: Lookup, website?: string): Choice | null {
  const [only] = l.candidates;
  if (l.candidates.length === 1 && only!.kind) return { business: only!.name, website: website || only!.website, profile: only!.kind };
  return null;
}

const describe = (c: LookupCandidate) => [c.category, c.address?.replace(/, United States$/, ""), c.rating ? `★ ${c.rating}${c.reviews ? ` (${c.reviews.toLocaleString("en-US")})` : ""}` : ""].filter(Boolean).join(" · ");

export function Clarify({ lookup, website, onChoose, onCancel }: { lookup: Lookup; website?: string; onChoose: (c: Choice) => void; onCancel: () => void }) {
  const many = lookup.candidates.length > 1;
  // Which candidate the owner picked (or the only one); null: none of them.
  const [picked, setPicked] = useState<LookupCandidate | null | undefined>(many ? undefined : (lookup.candidates[0] ?? null));

  const kindQuestion = (name: string): ApprovalCardQuestion => ({
    id: "kind",
    title: `What kind of place is ${name}?`,
    description: "So we ask AI the questions your customers ask.",
    options: KINDS,
  });

  const finish = (c: LookupCandidate | null, kind: ProfileId) =>
    onChoose({ business: c?.name ?? lookup.query, website: website || c?.website, profile: kind });

  // Step 1: which one is yours?
  if (picked === undefined) {
    const questions: ApprovalCardQuestion[] = [
      {
        id: "which",
        title: `Which ${lookup.query} is yours?`,
        description: `We found ${lookup.candidates.length} places on Google Maps in New York.`,
        options: [...lookup.candidates.map((c, i) => ({ value: String(i), label: c.name, description: describe(c) })), { value: NONE, label: "None of these", description: "Check it by the name you typed." }],
      },
    ];
    return (
      <ApprovalCard
        className="s-clarify"
        questions={questions}
        submitLabel="Continue"
        onDismiss={onCancel}
        onSubmit={(a: ApprovalCardAnswers) => {
          const v = a.which?.selected[0];
          const c = v === undefined || v === NONE ? null : (lookup.candidates[Number(v)] ?? null);
          if (c?.kind) finish(c, c.kind);
          else setPicked(c);
        }}
      />
    );
  }

  // Step 2: what kind of place, when the category didn't say.
  return (
    <ApprovalCard
      className="s-clarify"
      questions={[kindQuestion(picked?.name ?? lookup.query)]}
      submitLabel="Start the check"
      onDismiss={onCancel}
      onSubmit={(a: ApprovalCardAnswers) => {
        const k = a.kind?.selected[0] as ProfileId | undefined;
        if (k) finish(picked, k);
      }}
    />
  );
}
