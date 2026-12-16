const axios = require("axios");
const Path = require("../models/PathModel");
const Step = require("../models/StepsModel");
const UserPath = require("../models/UserPathsModel");

function getAgentBaseUrl() {
  return (process.env.AGENT_API_URL || "http://localhost:8001").replace(/\/+$/, "");
}

function getAgentKeyHeaders() {
  const apiKey = process.env.AGENT_API_KEY || process.env.GRAPH_API_KEY || "naavi-graph-sec-token";
  return { "x-api-key": apiKey };
}

function parseStepWeightMonths(stepDoc) {
  if (!stepDoc) return 1.0;
  const raw = stepDoc.macro_length || stepDoc.micro_length || stepDoc.length;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw > 12 ? Number((raw / 30).toFixed(2)) : raw;
  }
  const str = String(raw || "").trim().toLowerCase();
  if (!str) return 1.0;
  const match = str.match(/(\d+(?:\.\d+)?)\s*(year|yr|month|mo|week|wk|day|d)?/);
  if (!match) return 1.0;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0) return 1.0;
  const unit = match[2] || "month";
  if (unit.startsWith("y")) return Number((val * 12).toFixed(2));
  if (unit.startsWith("w")) return Number((val * 0.25).toFixed(2));
  if (unit.startsWith("d")) return Number((val / 30).toFixed(2));
  return Number(val.toFixed(2));
}

function getOrderedStepsForPath(pDoc, rawSteps = []) {
  if (Array.isArray(pDoc?.the_ids) && pDoc.the_ids.length > 0) {
    const stepLookup = {};
    rawSteps.forEach((s) => {
      stepLookup[String(s._id)] = s;
    });
    return pDoc.the_ids.map((entry, idx) => {
      const found = stepLookup[String(entry.step_id)];
      if (found) return found;
      return {
        _id: entry.step_id,
        name: entry.stepName || `Step ${idx + 1}`,
        macro_name: entry.stepName || `Step ${idx + 1}`,
        step_order: idx + 1,
      };
    });
  }
  return [...rawSteps].sort((a, b) => (a.step_order || 0) - (b.step_order || 0));
}

function buildSjteFlightMetrics({ pDoc, orderedSteps, completedIdsSet, currentStepId, enrolledAt }) {
  const totalSteps = orderedSteps.length || pDoc?.total_steps || pDoc?.the_ids?.length || 0;
  let totalDistance = 0;
  let completedDistance = 0;
  let currentWaypoint = null;
  let nextWaypoint = null;

  if (orderedSteps.length > 0) {
    orderedSteps.forEach((st, idx) => {
      const weight = parseStepWeightMonths(st);
      totalDistance += weight;
      const stIdStr = String(st._id || st.step_id || "");
      if (completedIdsSet.has(stIdStr)) {
        completedDistance += weight;
      }
      if (currentStepId && stIdStr === String(currentStepId)) {
        currentWaypoint = {
          stepNumber: st.step_order || idx + 1,
          title: st.macro_name || st.name || `Step ${idx + 1}`,
        };
        if (idx + 1 < orderedSteps.length) {
          const nextSt = orderedSteps[idx + 1];
          nextWaypoint = {
            stepNumber: nextSt.step_order || idx + 2,
            title: nextSt.macro_name || nextSt.name || `Step ${idx + 2}`,
          };
        }
      }
    });
  } else {
    totalDistance = totalSteps;
    completedDistance = completedIdsSet.size;
  }

  totalDistance = Number(totalDistance.toFixed(1));
  completedDistance = Number(Math.min(totalDistance, completedDistance).toFixed(1));
  const remainingDistance = Number(Math.max(0, totalDistance - completedDistance).toFixed(1));
  const progressPct =
    totalDistance > 0
      ? Math.min(100, Number(((completedDistance / totalDistance) * 100).toFixed(1)))
      : 0;

  if (!currentWaypoint) {
    if (
      String(currentStepId || "").toLowerCase() === "completed" ||
      (totalSteps > 0 && completedIdsSet.size >= totalSteps)
    ) {
      currentWaypoint = { stepNumber: totalSteps, title: "All Waypoints Completed" };
    } else if (orderedSteps.length > 0) {
      const firstPendingIdx = orderedSteps.findIndex(
        (st) => !completedIdsSet.has(String(st._id || st.step_id || ""))
      );
      const targetIdx = firstPendingIdx >= 0 ? firstPendingIdx : 0;
      const st = orderedSteps[targetIdx];
      currentWaypoint = {
        stepNumber: st.step_order || targetIdx + 1,
        title: st.macro_name || st.name || `Step ${targetIdx + 1}`,
      };
      if (targetIdx + 1 < orderedSteps.length) {
        const nextSt = orderedSteps[targetIdx + 1];
        nextWaypoint = {
          stepNumber: nextSt.step_order || targetIdx + 2,
          title: nextSt.macro_name || nextSt.name || `Step ${targetIdx + 2}`,
        };
      }
    }
  }

  const completedCount = completedIdsSet.size;
  const elapsedDays = enrolledAt
    ? Math.max(1, (Date.now() - new Date(enrolledAt).getTime()) / (1000 * 60 * 60 * 24))
    : 1;
  const velocityPerWeek =
    completedCount >= 2 && completedDistance > 0
      ? Number((completedDistance / (elapsedDays / 7)).toFixed(2))
      : null;

  let etaText = "Calibrating pace (2+ steps)";
  if (progressPct >= 100) {
    etaText = "Arrived (Completed)";
  } else if (velocityPerWeek && velocityPerWeek > 0) {
    const remWeeks = remainingDistance / velocityPerWeek;
    etaText =
      remWeeks >= 8
        ? `~${(remWeeks / 4.33).toFixed(1)} mo`
        : `~${Math.max(1, Math.round(remWeeks))} wk${Math.round(remWeeks) === 1 ? "" : "s"}`;
  }

  const flightStatus =
    progressPct >= 100 ? "Landed" : completedCount > 0 ? "Cruising" : "Pre-Flight";

  return {
    totalDistance,
    completedDistance,
    remainingDistance,
    progressPct,
    currentWaypoint,
    nextWaypoint,
    velocityPerWeek,
    etaText,
    flightStatus,
    unit: "mo",
  };
}

async function pushUserPathToPythonSjte(userPathDoc, pDoc = null, orderedSteps = null) {
  if (!userPathDoc?.email || !userPathDoc?.pathId) return false;
  try {
    const pathIdStr = String(userPathDoc.pathId);
    const resolvedPath = pDoc || (await Path.findById(userPathDoc.pathId).lean());
    if (!resolvedPath) return false;

    let stepsList = orderedSteps;
    if (!stepsList) {
      const rawSteps = await Step.find({ path_id: resolvedPath._id })
        .select("_id path_id name macro_name macro_length micro_length length step_order description")
        .lean();
      stepsList = getOrderedStepsForPath(resolvedPath, rawSteps);
    }

    const completedSet = new Set((userPathDoc.completedSteps || []).map((id) => String(id)));
    const stepTimings = userPathDoc.stepTimings || {};
    const completedOrders = [];
    const stepDurations = {};
    const payloadSteps = stepsList.map((st, idx) => {
      const orderNum = Number(st.step_order || idx + 1);
      const stIdStr = String(st._id || st.step_id || "");
      if (completedSet.has(stIdStr)) {
        completedOrders.push(orderNum);
        const timing = stepTimings[stIdStr];
        if (timing && Number(timing.durationHours) > 0) {
          stepDurations[String(orderNum)] = Number(timing.durationHours);
        }
      }
      return {
        step_order: orderNum,
        title: st.macro_name || st.name || `Step ${orderNum}`,
        description: st.description || "",
        duration: st.macro_length || (st.length ? `${st.length} Months` : "1 Month"),
      };
    });

    await axios.post(
      `${getAgentBaseUrl()}/api/internal/sjte/sync-userpath`,
      {
        student_email: userPathDoc.email,
        path_id: pathIdStr,
        path_title: resolvedPath.nameOfPath || resolvedPath.name || "Career Path",
        destination_coordinate: resolvedPath.program || resolvedPath.nameOfPath || resolvedPath.name || "Career Path",
        completed_step_orders: completedOrders,
        step_durations: stepDurations,
        total_steps: payloadSteps.length || resolvedPath.total_steps || 0,
        enrolled_at: userPathDoc.createdAt ? new Date(userPathDoc.createdAt).toISOString() : null,
        last_active_at: userPathDoc.updatedAt ? new Date(userPathDoc.updatedAt).toISOString() : new Date().toISOString(),
        steps: payloadSteps,
      },
      { headers: getAgentKeyHeaders(), timeout: 8000 }
    );
    return true;
  } catch (err) {
    console.warn("[SJTE Sync Warning]", err.message);
    return false;
  }
}

async function syncAllActiveUserPathsToSjte() {
  try {
    const activeUserPaths = await UserPath.find({ status: "active" }).lean();
    if (!activeUserPaths.length) return { synced: 0 };

    const pathIds = [...new Set(activeUserPaths.map((u) => String(u.pathId)))];
    const paths = await Path.find({ _id: { $in: pathIds } }).lean();
    const pathMap = {};
    paths.forEach((p) => {
      pathMap[String(p._id)] = p;
    });

    const allSteps = await Step.find({ path_id: { $in: pathIds } })
      .select("_id path_id name macro_name macro_length micro_length length step_order description")
      .lean();
    const stepsByPath = {};
    allSteps.forEach((s) => {
      const pid = String(s.path_id);
      if (!stepsByPath[pid]) stepsByPath[pid] = [];
      stepsByPath[pid].push(s);
    });

    let synced = 0;
    for (const up of activeUserPaths) {
      const pDoc = pathMap[String(up.pathId)];
      if (!pDoc) continue;
      const ordered = getOrderedStepsForPath(pDoc, stepsByPath[String(up.pathId)] || []);
      const ok = await pushUserPathToPythonSjte(up, pDoc, ordered);
      if (ok) synced += 1;
    }
    return { synced };
  } catch (err) {
    console.warn("[SJTE Bulk Sync Warning]", err.message);
    return { synced: 0 };
  }
}

module.exports = {
  parseStepWeightMonths,
  getOrderedStepsForPath,
  buildSjteFlightMetrics,
  pushUserPathToPythonSjte,
  syncAllActiveUserPathsToSjte,
};
