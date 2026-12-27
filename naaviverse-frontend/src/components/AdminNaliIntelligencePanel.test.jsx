import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import AdminNaliIntelligencePanel from "./AdminNaliIntelligencePanel";

describe("AdminNaliIntelligencePanel", () => {
  const origFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  test("renders loading, then all 3 panels from live APIs, and supports refresh", async () => {
    localStorage.setItem("superAdminToken", "mock_admin_jwt");
    let callCount = 0;
    global.fetch = jest.fn(async (url) => {
      callCount += 1;
      if (url.includes("/calibration/audit")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_evaluated: 228,
            irt_calibrated_count: 0,
            irt_active: false,
            dina_active: false,
            uncalibrated_fallback: "bkt_staircase_v1",
            items: [{ valid_response_count: 14, distinct_students: 3 }],
          }),
        };
      }
      if (url.includes("/content/quality")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_questions: 228,
            difficulty_distribution: { easy: 76, medium: 76, hard: 76 },
            flagged_low_quality: [],
            overexposed_questions: [],
            duplicate_prompt_groups: [],
          }),
        };
      }
      if (url.includes("/content/coverage")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_approved_objectives: 52,
            total_approved_skills: 38,
            total_approved_questions: 228,
            skills_missing_questions: [],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          total_records: 4,
          avg_learning_delta: 0.125,
          retention_reassessments_count: 1,
          retention_recovered_count: 1,
          gap_reappearance_count: 0,
          misconceptions_resolved_total: 2,
          failed_interventions_count: 0,
        }),
      };
    });

    render(<AdminNaliIntelligencePanel apiBase="http://localhost:4545" />);
    expect(screen.getByText(/Loading live NALI Admin Intelligence/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("nv-panel-calibration")).toBeInTheDocument();
      expect(screen.getByTestId("nv-panel-quality")).toBeInTheDocument();
      expect(screen.getByTestId("nv-panel-reflection")).toBeInTheDocument();
    });

    expect(screen.getByText(/52 Objectives • 38 Skills • 228 Questions/i)).toBeInTheDocument();
    expect(screen.getByText(/Gated — Fallback Active/i)).toBeInTheDocument();
    expect(screen.getByText(/Total Reflections:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Refresh/i }));
    await waitFor(() => expect(callCount).toBe(8));
  });

  test("handles empty reflection records without fabricated fallback metrics", async () => {
    localStorage.setItem("superAdminToken", "mock_admin_jwt");
    global.fetch = jest.fn(async (url) => {
      if (url.includes("/reflection/analytics")) {
        return { ok: true, status: 200, json: async () => ({ total_records: 0 }) };
      }
      return { ok: true, status: 200, json: async () => ({ total_evaluated: 0, items: [] }) };
    });

    render(<AdminNaliIntelligencePanel apiBase="http://localhost:4545" />);
    await waitFor(() => {
      expect(screen.getByText(/No reflection records recorded yet/i)).toBeInTheDocument();
    });
  });

  test("blocks non-admin / missing token and handles unavailable APIs cleanly", async () => {
    render(<AdminNaliIntelligencePanel apiBase="http://localhost:4545" />);
    await waitFor(() => {
      expect(screen.getByText(/Admin authentication required/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId("nv-panel-calibration")).not.toBeInTheDocument();

    localStorage.setItem("superAdminToken", "student_jwt");
    global.fetch = jest.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    render(<AdminNaliIntelligencePanel apiBase="http://localhost:4545" />);
    await waitFor(() => {
      expect(screen.getByText(/Admin access denied \(HTTP 403\)/i)).toBeInTheDocument();
    });
  });
});
