import React, { useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function getAuthHeaders() {
  const token = sessionStorage.getItem("nv_auth_token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export default function InterventionPlanCard({ pathId, canonicalStepId, gapSkillIds = [], onStartReassessment }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!gapSkillIds.length) return;
    let cancelled = false;
    async function generate() {
      setBusy(true);
      try {
        const res = await fetch(`${API}/api/nali/interventions/generate`, {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            path_id: pathId,
            canonical_step_id: canonicalStepId,
            gap_skill_ids: gapSkillIds,
            budget_tier: "free",
            preferred_format: "interactive_practice",
            idempotency_key: `intv_${pathId}_${canonicalStepId}_${gapSkillIds.join(",")}`,
          }),
        });
        if (res.ok && !cancelled) setPlan(await res.json());
      } catch {
        // ignore
      } finally {
        if (!cancelled) setBusy(false);
      }
    }
    generate();
    return () => { cancelled = true; };
  }, [pathId, canonicalStepId, gapSkillIds.join(",")]);

  const handleComplete = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const res = await fetch(`${API}/api/nali/interventions/${plan.intervention_id}/complete`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          completed_resource_ids: plan.recommended_resource_ids || [],
          time_spent_mins: 25,
          idempotency_key: `comp_${plan.intervention_id}`,
        }),
      });
      if (res.ok && onStartReassessment) {
        onStartReassessment(plan.intervention_id);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!plan) return busy ? <div style={{ marginTop: 10, fontSize: 12 }}>Generating personalized plan...</div> : null;

  return (
    <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: "#fff", border: "1px solid #86efac" }}>
      <div style={{ fontWeight: 700, fontSize: 13, color: "#14532d", marginBottom: 6 }}>
        Personalized Remediation Plan ({(plan.plan_steps || []).length} steps)
      </div>
      {(plan.plan_steps || []).map((st) => (
        <div key={st.order} style={{ fontSize: 12, color: "#334155", marginBottom: 4 }}>
          {st.order}. {st.action} (~{st.estimated_mins}m)
        </div>
      ))}
      <button
        type="button"
        disabled={busy}
        onClick={handleComplete}
        style={{ marginTop: 8, padding: "7px 14px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
      >
        Complete Practice & Start Reassessment
      </button>
    </div>
  );
}
