import { useState } from "react";
import NALIStepPanel from "../components/nali/NALIStepPanel";
import {
  IconArrowRight,
  IconFileText,
  IconHandshake,
  IconMap,
  IconMessageSquare,
  IconMicroscope,
  IconUsers,
  IconUser,
} from "./Icons";

const VIEWS = [
  { key: "macro", label: "Macro", Icon: IconMap, tag: "pill-teal", desc: "Big picture overview for this phase" },
  { key: "micro", label: "Micro", Icon: IconMicroscope, tag: "pill-blue", desc: "Detailed execution guidance for this step" },
  { key: "nano", label: "Nano", Icon: IconHandshake, tag: "pill-coral", desc: "Personalized guidance and review focus" },
];

function richText(value, fallback) {
  let target = value != null && value !== "" ? value : fallback;
  if (target && typeof target === "object") {
    if (typeof target.strategic_context === "string" && target.strategic_context.trim()) target = target.strategic_context;
    else if (typeof target.coursework_context === "string" && target.coursework_context.trim()) target = target.coursework_context;
    else if (typeof target.evaluation_context === "string" && target.evaluation_context.trim()) target = target.evaluation_context;
    else if (typeof target.description === "string" && target.description.trim()) target = target.description;
    else if (typeof target.text === "string" && target.text.trim()) target = target.text;
    else if (typeof target.content === "string" && target.content.trim()) target = target.content;
    else if (typeof target.details === "string" && target.details.trim()) target = target.details;
    else if (typeof target.desc === "string" && target.desc.trim()) target = target.desc;
    else target = JSON.stringify(target);
  }
  return typeof target === "string" && target.trim()
    ? target.trim()
    : (typeof fallback === "string" ? fallback.trim() : "");
}

function renderDetailedContent(value, fallback) {
  const raw = richText(value, fallback);
  if (!raw) return null;
  const paragraphs = raw.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  if (paragraphs.length <= 1) {
    return <p className="macro-ov-body">{raw}</p>;
  }
  return (
    <div className="macro-ov-content">
      {paragraphs.map((para, idx) => (
        <p key={idx} className="macro-ov-body">
          {para}
        </p>
      ))}
    </div>
  );
}

export default function StepDetail({ step, pathId = "default", pathVersion = 1, profile = {}, initialView = "macro", onViewClick }) {
  const [active, setActive] = useState(initialView);
  if (!step) return null;

  const stepDescription = step.description || step.desc || step.details || (step.macro_view && (step.macro_view.strategic_context || step.macro_view.description)) || "";

  const view = VIEWS.find(v => v.key === active);
  const nanoOptions = [
    { Icon: IconUser, label: "1:1 Mentor session", desc: `Review your ${step.title} plan with a domain expert, pressure-test the next deliverable, and leave with a prioritized action list for this exact phase.`, tag: "pill-coral" },
    { Icon: IconUsers, label: "Small cohort", desc: `Work with peers at the same stage so you can compare progress, share blockers, and build accountability around the outcome of ${step.title}.`, tag: "pill-lavender" },
    { Icon: IconMessageSquare, label: "Community critique", desc: "Post your milestone output and ask for targeted feedback on gaps, missing evidence, and whether your work matches the goal requirements.", tag: "pill-blue" },
    { Icon: IconFileText, label: "Expert review", desc: "Submit your portfolio, project, resume, plan, or assessment for detailed feedback tied to this milestone and your final destination.", tag: "pill-amber" },
  ];

  return (
    <div className="page">
      <div className="sd-header card">
        <div className="sd-header-top">
          <span className="pill pill-teal">{step.duration}</span>
          <span style={{ fontSize: 13, color: "var(--text3)" }}>Phase {step.id}</span>
        </div>
        <h2 className="sd-title">{step.title}</h2>
        <p className="sd-desc">{stepDescription}</p>
        <NALIStepPanel step={step} pathId={pathId} pathVersion={pathVersion} profile={profile} />
      </div>

      <div className="sd-tabs">
        {VIEWS.map(v => (
          <button
            key={v.key}
            className={`sd-tab ${active === v.key ? "sd-tab--active" : ""}`}
            onClick={() => setActive(v.key)}
          >
            <span className="sd-tab-icon"><v.Icon size={20} /></span>
            <span className="sd-tab-label">{v.label}</span>
          </button>
        ))}
      </div>

      <div className="sd-content" key={active}>
        {active === "macro" && (
          <div>
            <div className="sd-view-intro">
              <span className={`pill ${view.tag}`}>{view.label} view</span>
              <p className="sd-view-desc">{view.desc}</p>
            </div>
            <div className="step-reading-card card">
              <div className="macro-ov-title">
                {step.macro_view?.title || `Macro Vision: ${step.title}`}
              </div>
              {renderDetailedContent(
                step.macro_view?.description || step.macro_view?.strategic_context || step.macro_view,
                `Understand the strategic role of ${step.title} in your academic preparation and university admissions roadmap during this ${step.duration} milestone.`
              )}
            </div>
          </div>
        )}

        {active === "micro" && (
          <div>
            <div className="sd-view-intro">
              <span className={`pill ${view.tag}`}>{view.label} view</span>
              <p className="sd-view-desc">{view.desc}</p>
            </div>
            <div className="step-reading-card card step-reading-card--micro">
              <div className="macro-ov-title">
                {step.micro_view?.title || `Micro Roadmap: ${step.title}`}
              </div>
              {renderDetailedContent(
                step.micro_view?.description || step.micro_view?.coursework_context || step.micro_view || step.detailed_description || step.details || step.content,
                `Work through the textbook exercises, problem sets, and key study tasks for ${step.title} across this ${step.duration} period.`
              )}
            </div>
          </div>
        )}

        {active === "nano" && (
          <div>
            <div className="sd-view-intro">
              <span className={`pill ${view.tag}`}>{view.label} view</span>
              <p className="sd-view-desc">{view.desc}</p>
            </div>
            <div className="step-reading-card card step-reading-card--nano">
              <div className="macro-ov-title">
                {step.nano_view?.title || `Nano Mastery & Audit: ${step.title}`}
              </div>
              {renderDetailedContent(
                step.nano_view?.description || step.nano_view?.evaluation_context || step.nano_view,
                `Audit concept mastery, review practice results, and target diagnostic feedback for ${step.title}.`
              )}
            </div>
            <div className="nano-options">
              {nanoOptions.map((opt, i) => (
                <div key={i} className="nano-opt card card-clickable" onClick={() => onViewClick("nano")}>
                  <div className="nano-opt-icon"><opt.Icon size={28} /></div>
                  <div className="nano-opt-body">
                    <div className="nano-opt-label">{opt.label}</div>
                    <div className="nano-opt-desc">{opt.desc}</div>
                  </div>
                  <span className={`pill ${opt.tag} browse-pill`} style={{ flexShrink: 0 }}>
                    Browse <IconArrowRight size={13} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="sd-market-cta card">
        <div className="sd-market-cta-text">
          <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 4 }}>
            Ready to find resources for this step?
          </div>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>
            Browse recommendations tailored to <strong>{step.title}</strong> and the active {active} view.
          </div>
        </div>
        <button className="btn-primary" onClick={() => onViewClick(active)}>
          Open Marketplace <IconArrowRight size={18} />
        </button>
      </div>

      <style>{`
        .sd-header { padding: 28px 28px 24px; margin-bottom: 28px; }
        .sd-header-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
        .sd-title { font-family: var(--font-display); font-size: 20px; color: var(--text); margin-bottom: 10px; font-weight: 700; }
        .sd-desc { font-size: 13px; color: var(--text2); line-height: 1.7; white-space: pre-line; }
        .sd-tabs { display: flex; gap: 10px; margin-bottom: 28px; flex-wrap: wrap; }
        .sd-tab {
          display: flex; align-items: center; gap: 8px; padding: 12px 22px;
          border-radius: var(--radius); border: 1.5px solid var(--border);
          background: var(--bg2); cursor: pointer; font-family: var(--font-body);
          font-size: 15px; font-weight: 500; color: var(--text2);
          transition: all 0.2s; flex: 1; justify-content: center;
        }
        .sd-tab:hover { border-color: var(--accent); color: var(--accent); }
        .sd-tab--active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent2); }
        .sd-tab-icon { display: flex; align-items: center; }
        .sd-content { animation: fadeUp 0.3s ease both; }
        .sd-view-intro { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; flex-wrap: wrap; }
        .sd-view-desc { font-size: 14px; color: var(--text2); }
        .step-reading-card { padding: 24px; margin-bottom: 24px; }
        .step-reading-card--micro { border-left: 4px solid var(--blue);  }
        .step-reading-card--nano  { border-left: 4px solid var(--red);   }
        .macro-ov-title { font-weight: 700; font-size: 15px; margin-bottom: 12px; color: var(--text); letter-spacing: -0.01em; }
        .macro-ov-content { display: flex; flex-direction: column; gap: 12px; }
        .macro-ov-body { font-size: 14px; color: #334155; line-height: 1.75; white-space: pre-line; }
        .nano-options { display: flex; flex-direction: column; gap: 14px; }
        .nano-opt { display: flex; align-items: center; gap: 16px; padding: 18px 20px; }
        .nano-opt-icon { display: flex; color: var(--accent); flex-shrink: 0; }
        .browse-pill { display: inline-flex; align-items: center; gap: 4px; }
        .nano-opt-body { flex: 1; }
        .nano-opt-label { font-size: 15px; font-weight: 600; color: var(--text); margin-bottom: 4px; }
        .nano-opt-desc { font-size: 13px; color: var(--text2); line-height: 1.6; }
        .sd-market-cta {
          display: flex; align-items: center; justify-content: space-between;
          gap: 20px; flex-wrap: wrap; padding: 24px 28px; margin-top: 36px;
          border: 1.5px solid var(--accent-soft);
          background: linear-gradient(135deg, #F0FBF7 0%, #FFF 100%);
        }
        .sd-market-cta-text { flex: 1; }

        @media (max-width: 760px) {
          .sd-header { padding: 18px 16px; margin-bottom: 16px; }
          .sd-title { font-size: 18px; line-height: 1.35; }
          .sd-desc { font-size: 12.5px; line-height: 1.65; }
          .sd-tabs { gap: 6px; margin-bottom: 18px; flex-wrap: nowrap; }
          .sd-tab { min-width: 0; padding: 10px 6px; gap: 5px; font-size: 12.5px; }
          .sd-tab-icon svg { width: 17px; height: 17px; }
          .sd-view-intro { margin-bottom: 14px; gap: 8px; }
          .sd-view-desc { font-size: 12px; flex: 1; }
          .step-reading-card { padding: 18px 16px; margin-bottom: 18px; }
          .macro-ov-body { font-size: 12.5px; line-height: 1.7; }

          .sd-market-cta {
            flex-direction: column;
            align-items: stretch;
            gap: 16px;
            padding: 18px 16px;
            margin-top: 24px;
          }

          .sd-market-cta-text {
            width: 100%;
          }

          .nano-options {
            gap: 12px;
          }

          .nano-opt {
            flex-direction: column;
            align-items: stretch;
            padding: 16px;
          }

          .nano-opt-icon {
            justify-content: center;
          }
        }
      `}</style>
    </div>
  );
}
