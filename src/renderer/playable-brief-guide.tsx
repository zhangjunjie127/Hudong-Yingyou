import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Clapperboard, X } from "./icons.js";
import { t } from "./i18n.js";

/** The creative brief collected by the step-by-step guide, in the order it is asked. */
export interface PlayableBrief {
  genre: string;
  idea: string;
  lead: string;
  tone: string;
  length: string;
  branching: string;
  platform: string;
  aspect: string;
  resolution: string;
  visualStyle: string;
}

export type PlayableBriefField = keyof PlayableBrief;

interface BriefOption {
  /** Stable identifier, also what the guide records before translation. */
  id: string;
  label: string;
}

interface BriefStep {
  field: PlayableBriefField;
  label: string;
  options: BriefOption[];
  /** Steps that also accept free text, such as the story idea or the lead character. */
  freeText?: boolean;
}

const BRIEF_FIELDS: PlayableBriefField[] = [
  "genre",
  "idea",
  "lead",
  "tone",
  "length",
  "branching",
  "platform",
  "aspect",
  "resolution",
  "visualStyle",
];

const option = (id: string, label: string): BriefOption => ({ id, label });

/** Questions asked one at a time before the AI starts writing. */
export function playableBriefSteps(): BriefStep[] {
  return [
    {
      field: "genre",
      label: t("briefGuide.field.genre"),
      options: [
        option("romance", t("briefGuide.genre.romance")),
        option("mystery", t("briefGuide.genre.mystery")),
        option("urban", t("briefGuide.genre.urban")),
        option("costume", t("briefGuide.genre.costume")),
        option("fantasy", t("briefGuide.genre.fantasy")),
        option("scifi", t("briefGuide.genre.scifi")),
        option("comedy", t("briefGuide.genre.comedy")),
        option("horror", t("briefGuide.genre.horror")),
      ],
    },
    { field: "idea", label: t("briefGuide.field.idea"), options: [], freeText: true },
    { field: "lead", label: t("briefGuide.field.lead"), options: [], freeText: true },
    {
      field: "tone",
      label: t("briefGuide.field.tone"),
      options: [
        option("suspense", t("briefGuide.tone.suspense")),
        option("warm", t("briefGuide.tone.warm")),
        option("funny", t("briefGuide.tone.funny")),
        option("epic", t("briefGuide.tone.epic")),
        option("dark", t("briefGuide.tone.dark")),
      ],
    },
    {
      field: "length",
      label: t("briefGuide.field.length"),
      options: [
        option("episodes-3", t("composer.writingGuide.options.scope.episodes-3")),
        option("episodes-6", t("composer.writingGuide.options.scope.episodes-6")),
        option("complete", t("composer.writingGuide.options.scope.complete")),
        option("micro", t("briefGuide.length.micro")),
        option("short", t("briefGuide.length.short")),
        option("medium", t("briefGuide.length.medium")),
        option("long", t("briefGuide.length.long")),
      ],
    },
    {
      field: "branching",
      label: t("briefGuide.field.branching"),
      options: [
        option("routes", t("briefGuide.branching.routes")),
        option("linear", t("briefGuide.branching.linear")),
        option("hybrid", t("briefGuide.branching.hybrid")),
      ],
    },
    {
      field: "platform",
      label: t("briefGuide.field.platform"),
      options: [
        option("douyin", t("briefGuide.platform.douyin")),
        option("kuaishou", t("briefGuide.platform.kuaishou")),
        option("channels", t("briefGuide.platform.channels")),
        option("bilibili", t("briefGuide.platform.bilibili")),
        option("youtube", t("briefGuide.platform.youtube")),
      ],
    },
    {
      field: "aspect",
      label: t("briefGuide.field.aspect"),
      options: [
        option("portrait", t("briefGuide.aspect.portrait")),
        option("landscape", t("briefGuide.aspect.landscape")),
        option("square", t("briefGuide.aspect.square")),
      ],
    },
    {
      field: "resolution",
      label: t("briefGuide.field.resolution"),
      options: [
        option("p720", t("briefGuide.resolution.p720")),
        option("p1080", t("briefGuide.resolution.p1080")),
        option("uhd", t("briefGuide.resolution.uhd")),
      ],
    },
    {
      field: "visualStyle",
      label: t("briefGuide.field.visualStyle"),
      options: [
        option("anime2d", t("briefGuide.visualStyle.anime2d")),
        option("realistic3d", t("briefGuide.visualStyle.realistic3d")),
        option("liveAction", t("briefGuide.visualStyle.liveAction")),
        option("handDrawn", t("briefGuide.visualStyle.handDrawn")),
        option("pixel", t("briefGuide.visualStyle.pixel")),
      ],
    },
  ];
}

/** The confirmed brief as a prompt the agent can act on. */
export function formatPlayableBriefPrompt(brief: PlayableBrief): string {
  const rows = BRIEF_FIELDS.map(
    (field) => `${t(`briefGuide.field.${field}` as "briefGuide.field.genre")}：${brief[field] || t("briefGuide.aiDecides")}`,
  );
  return [t("briefGuide.promptHeader"), ...rows, "", t("briefGuide.promptInstruction")].join("\n");
}

interface PlayableBriefGuideProps {
  open: boolean;
  onClose: () => void;
  /** Receives the prompt built from the confirmed brief. */
  onConfirm: (prompt: string, brief: PlayableBrief) => void;
}

export function PlayableBriefGuide({ open, onClose, onConfirm }: PlayableBriefGuideProps) {
  const steps = useMemo(playableBriefSteps, []);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Partial<PlayableBrief>>({});
  const [freeText, setFreeText] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setAnswers({});
    setFreeText("");
    setDone(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const step = steps[index];
  const brief = Object.fromEntries(
    BRIEF_FIELDS.map((field) => [field, answers[field] ?? t("briefGuide.aiDecides")]),
  ) as unknown as PlayableBrief;

  const answer = (field: PlayableBriefField, value: string) => {
    setAnswers((current) => ({ ...current, [field]: value }));
    setFreeText("");
    if (index === steps.length - 1) setDone(true);
    else setIndex(index + 1);
  };

  const restart = () => {
    setIndex(0);
    setAnswers({});
    setFreeText("");
    setDone(false);
  };

  return (
    <div className="brief-guide-backdrop" role="presentation" onClick={onClose}>
      <section
        className="brief-guide"
        role="dialog"
        aria-modal="true"
        aria-label={t("briefGuide.title")}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="brief-guide-head">
          <div className="brief-guide-title">
            <Clapperboard size={16} aria-hidden="true" />
            <span>{t("briefGuide.title")}</span>
          </div>
          <button className="icon-button" type="button" aria-label={t("briefGuide.close")} title={t("briefGuide.close")} onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </button>
        </header>

        {done ? (
          <>
            <div className="brief-guide-summary">
              <p className="brief-guide-summary-title">{t("briefGuide.summaryTitle")}</p>
              <dl>
                {BRIEF_FIELDS.map((field) => (
                  <div className="brief-guide-summary-row" key={field}>
                    <dt>{t(`briefGuide.field.${field}` as "briefGuide.field.genre")}</dt>
                    <dd>{brief[field]}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <footer className="brief-guide-actions">
              <button type="button" className="brief-guide-secondary" onClick={restart}>{t("briefGuide.restart")}</button>
              <button type="button" className="brief-guide-primary" onClick={() => onConfirm(formatPlayableBriefPrompt(brief), brief)}>
                {t("briefGuide.confirm")}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </footer>
          </>
        ) : (
          <>
            <div className="brief-guide-progress">
              <span>{t("briefGuide.progress", { current: index + 1, total: steps.length })}</span>
              <div className="brief-guide-progress-bar" role="presentation">
                <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
              </div>
            </div>

            <p className="brief-guide-question">{step.label}</p>

            {step.options.length ? (
              <div className="brief-guide-options" role="group" aria-label={step.label}>
                {step.options.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`brief-guide-option${answers[step.field] === entry.label ? " is-selected" : ""}`}
                    aria-pressed={answers[step.field] === entry.label}
                    onClick={() => answer(step.field, entry.label)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            ) : null}

            {step.freeText ? (
              <div className="brief-guide-free-text">
                <input
                  type="text"
                  value={freeText}
                  placeholder={t("briefGuide.freeTextPlaceholder")}
                  aria-label={step.label}
                  onChange={(event) => setFreeText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && freeText.trim()) answer(step.field, freeText.trim());
                  }}
                />
                <button
                  type="button"
                  disabled={!freeText.trim()}
                  onClick={() => answer(step.field, freeText.trim())}
                >
                  {t("briefGuide.useText")}
                </button>
              </div>
            ) : null}

            <footer className="brief-guide-actions">
              <button
                type="button"
                className="brief-guide-secondary"
                onClick={() => (index === 0 ? onClose() : setIndex(index - 1))}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {t("briefGuide.back")}
              </button>
              <button type="button" className="brief-guide-secondary" onClick={() => answer(step.field, t("briefGuide.aiDecides"))}>
                {t("briefGuide.aiDecides")}
              </button>
              {step.options.length || step.freeText ? null : (
                <button type="button" className="brief-guide-primary" onClick={() => answer(step.field, t("briefGuide.aiDecides"))}>
                  {t("briefGuide.next")}
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
