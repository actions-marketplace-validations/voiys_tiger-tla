/**
 * XState v6 `machineToJSON()` structural extraction, TLA+ drift checking (`checkMachineDrift`),
 * and starter TLA+ skeleton generation (`machineToTlaSkeleton`).
 *
 * Uses explicit work stacks (zero recursion) matching XState v6's `MachineJSON` schema.
 */

function toTransitionArray(raw) {
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function extractTargets(transitions) {
  const out = [];
  for (const t of transitions) {
    if (!t || typeof t !== "object") continue;
    if (typeof t.target === "string") {
      out.push(t.target);
    } else if (Array.isArray(t.target)) {
      for (const item of t.target) {
        if (typeof item === "string") out.push(item);
      }
    }
  }
  return out;
}

function isDynamicTransition(transitions) {
  for (const t of transitions) {
    if (!t || typeof t !== "object") continue;
    if (typeof t["@code"] === "string" || typeof t["@expr"] === "string") return true;
    if (t.to && typeof t.to === "object") return true;
  }
  return false;
}

/**
 * Extracts flattened state paths, atomic states, handled events, delays, and transition edges
 * from an XState v6 `MachineJSON` object (`machineToJSON(machine)`).
 */
export function extractMachineStructure(machineJson) {
  if (!machineJson || typeof machineJson !== "object") {
    throw new Error("extractMachineStructure: expected a MachineJSON object");
  }

  const states = [];
  const atomicStates = [];
  const eventsSet = new Set();
  const delaysSet = new Set();
  const transitions = [];

  if (machineJson.delays && typeof machineJson.delays === "object") {
    for (const k of Object.keys(machineJson.delays)) delaysSet.add(k);
  }

  const stack = [{ path: "", node: machineJson }];
  while (stack.length > 0) {
    const { path, node } = stack.pop();
    if (!node || typeof node !== "object") continue;

    const childStates = node.states && typeof node.states === "object" ? node.states : null;
    const childKeys = childStates ? Object.keys(childStates) : [];
    const isLeaf = childKeys.length === 0 && node.type !== "compound" && node.type !== "parallel";

    if (path.length > 0) {
      states.push(path);
      if (isLeaf && node.type !== "history") {
        atomicStates.push(path);
      }
    }

    if (node.on && typeof node.on === "object") {
      for (const [evName, rawCfg] of Object.entries(node.on)) {
        eventsSet.add(evName);
        const arr = toTransitionArray(rawCfg);
        transitions.push({
          from: path || "<root>",
          event: evName,
          targets: extractTargets(arr),
          dynamic: isDynamicTransition(arr),
        });
      }
    }

    if (node.after && typeof node.after === "object") {
      for (const [delayKey, rawCfg] of Object.entries(node.after)) {
        delaysSet.add(delayKey);
        const arr = toTransitionArray(rawCfg);
        transitions.push({
          from: path || "<root>",
          event: `after:${delayKey}`,
          targets: extractTargets(arr),
          dynamic: isDynamicTransition(arr),
        });
      }
    }

    if (node.always) {
      const arr = toTransitionArray(node.always);
      transitions.push({
        from: path || "<root>",
        event: "<always>",
        targets: extractTargets(arr),
        dynamic: isDynamicTransition(arr),
      });
    }

    if (node.invoke) {
      const invokes = Array.isArray(node.invoke) ? node.invoke : [node.invoke];
      for (const inv of invokes) {
        if (!inv || typeof inv !== "object") continue;
        const src = typeof inv.src === "string" ? inv.src : inv.id ?? "invoke";
        if (inv.onDone) eventsSet.add(`xstate.done.actor.${inv.id ?? src}`);
        if (inv.onError) eventsSet.add(`xstate.error.actor.${inv.id ?? src}`);
        if (inv.onTimeout) eventsSet.add(`xstate.timeout.actor.${inv.id ?? src}`);
      }
    }

    if (childStates) {
      for (let i = childKeys.length - 1; i >= 0; i -= 1) {
        const key = childKeys[i];
        const nextPath = path.length > 0 ? `${path}.${key}` : key;
        stack.push({ path: nextPath, node: childStates[key] });
      }
    }
  }

  states.sort();
  atomicStates.sort();
  const events = [...eventsSet].sort();
  const delays = [...delaysSet].sort();
  const internalEvents = Array.isArray(machineJson.internalEvents)
    ? [...machineJson.internalEvents].sort()
    : [];

  return {
    id: typeof machineJson.id === "string" ? machineJson.id : "(machine)",
    version: typeof machineJson.version === "string" ? machineJson.version : null,
    initial: typeof machineJson.initial === "string" ? machineJson.initial : null,
    states,
    atomicStates,
    events,
    internalEvents,
    delays,
    transitions,
  };
}

function resolveMetadata(modelOrMetadata) {
  if (!modelOrMetadata || typeof modelOrMetadata !== "object") {
    throw new Error("checkMachineDrift: expected a Model or ModelMetadata object");
  }
  if (typeof modelOrMetadata.metadata === "function") {
    return modelOrMetadata.metadata();
  }
  if (Array.isArray(modelOrMetadata.actions) && Array.isArray(modelOrMetadata.variables)) {
    return modelOrMetadata;
  }
  throw new Error("checkMachineDrift: second argument must be a Model or ModelMetadata");
}

/**
 * Checks structural drift between an XState v6 `MachineJSON` (`machineToJSON(machine)`) and
 * a `tiger-tla` specification (`model.metadata()`).
 *
 * Verifies every XState event maps to a TLA+ action and every non-ignored TLA+ action has a
 * corresponding XState event; optionally checks atomic state names against `specStates`.
 */
export function checkMachineDrift(machineJson, modelOrMetadata, options = {}) {
  const {
    eventToAction = {},
    ignoreMachineEvents = [],
    ignoreSpecActions = [],
    specStates = null,
    stateMap = {},
    ignoreMachineStates = [],
  } = options;

  const structure = extractMachineStructure(machineJson);
  const meta = resolveMetadata(modelOrMetadata);

  const ignoredEvents = new Set(ignoreMachineEvents);
  const ignoredActions = new Set(ignoreSpecActions);
  const specActionSet = new Set(meta.actions);
  const mappedSpecActions = new Set();
  const unmappedMachineEvents = [];

  for (const ev of structure.events) {
    if (ignoredEvents.has(ev)) continue;
    const actionName =
      typeof eventToAction === "function"
        ? eventToAction(ev)
        : Object.prototype.hasOwnProperty.call(eventToAction, ev)
          ? eventToAction[ev]
          : ev;
    if (!actionName || !specActionSet.has(actionName)) {
      unmappedMachineEvents.push(ev);
    } else {
      mappedSpecActions.add(actionName);
    }
  }

  const unmappedSpecActions = [];
  for (const act of meta.actions) {
    if (ignoredActions.has(act)) continue;
    if (!mappedSpecActions.has(act)) {
      unmappedSpecActions.push(act);
    }
  }

  const unmappedMachineStates = [];
  const unmappedSpecStates = [];
  if (Array.isArray(specStates)) {
    const ignoredStates = new Set(ignoreMachineStates);
    const specStateSet = new Set(specStates);
    const mappedSpecStates = new Set();
    for (const st of structure.atomicStates) {
      if (ignoredStates.has(st)) continue;
      const specSt = Object.prototype.hasOwnProperty.call(stateMap, st) ? stateMap[st] : st;
      if (!specStateSet.has(specSt)) {
        unmappedMachineStates.push(st);
      } else {
        mappedSpecStates.add(specSt);
      }
    }
    for (const st of specStates) {
      if (!mappedSpecStates.has(st)) {
        unmappedSpecStates.push(st);
      }
    }
  }

  const ok =
    unmappedMachineEvents.length === 0 &&
    unmappedSpecActions.length === 0 &&
    unmappedMachineStates.length === 0 &&
    unmappedSpecStates.length === 0;

  const parts = [];
  if (unmappedMachineEvents.length > 0) {
    parts.push(`unmapped XState events: ${unmappedMachineEvents.join(", ")}`);
  }
  if (unmappedSpecActions.length > 0) {
    parts.push(`unmapped TLA+ actions: ${unmappedSpecActions.join(", ")}`);
  }
  if (unmappedMachineStates.length > 0) {
    parts.push(`unmapped XState states: ${unmappedMachineStates.join(", ")}`);
  }
  if (unmappedSpecStates.length > 0) {
    parts.push(`unmapped TLA+ states: ${unmappedSpecStates.join(", ")}`);
  }

  return {
    ok,
    machineId: structure.id,
    module: meta.module,
    structure,
    metadata: meta,
    unmappedMachineEvents,
    unmappedSpecActions,
    unmappedMachineStates,
    unmappedSpecStates,
    summary: ok
      ? `No structural drift between XState '${structure.id}' and TLA+ '${meta.module}'.`
      : `Structural drift between XState '${structure.id}' and TLA+ '${meta.module}': ${parts.join("; ")}.`,
  };
}

function sanitizeTlaIdent(raw, fallback) {
  const cleaned = String(raw ?? "")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/^_+/, "");
  if (!cleaned || /^[0-9]/.test(cleaned)) return `${fallback}_${cleaned}`;
  return cleaned;
}

/**
 * Generates a starter TLA+ specification and `.cfg` skeleton from an XState v6 `MachineJSON`.
 * Intentionally scaffolds state enums, `TypeOK`, `Init`, and event-named action stubs without
 * attempting to transpile arbitrary JavaScript guards or assignments.
 */
export function machineToTlaSkeleton(machineJson, options = {}) {
  const structure = extractMachineStructure(machineJson);
  const moduleName = sanitizeTlaIdent(options.moduleName ?? structure.id, "Machine");
  const stateVar = sanitizeTlaIdent(options.stateVar ?? "value", "value");
  const contextVars =
    machineJson.context && typeof machineJson.context === "object" && !Array.isArray(machineJson.context)
      ? Object.keys(machineJson.context).filter((k) => k !== stateVar)
      : [];
  const allVars = [stateVar, ...contextVars.map((k) => sanitizeTlaIdent(k, "ctx"))];
  const stateLiterals =
    structure.atomicStates.length > 0
      ? structure.atomicStates.map((s) => JSON.stringify(s)).join(", ")
      : '"init"';
  const initState = structure.initial ?? structure.atomicStates[0] ?? "init";

  const actionNames = [];
  const actionDefs = [];
  const byEvent = new Map();
  for (const tr of structure.transitions) {
    if (tr.event === "<always>") continue;
    if (!byEvent.has(tr.event)) byEvent.set(tr.event, []);
    byEvent.get(tr.event).push(tr);
  }

  for (const [evName, edges] of byEvent.entries()) {
    const actName = evName.startsWith("after:")
      ? sanitizeTlaIdent(`After_${evName.slice(6)}`, "After")
      : sanitizeTlaIdent(evName, "Act");
    actionNames.push(actName);
    const disjuncts = [];
    for (const edge of edges) {
      const fromGuard =
        edge.from !== "<root>" ? `${stateVar} = ${JSON.stringify(edge.from)}` : "TRUE";
      const targetRaw = edge.targets[0];
      const cleanTarget = targetRaw ? targetRaw.replace(/^#[^.]*\./, "").replace(/^\./, "") : null;
      const nextVal = cleanTarget
        ? `${stateVar}' = ${JSON.stringify(cleanTarget)}`
        : edge.dynamic
          ? `${stateVar}' \\in States`
          : `UNCHANGED ${stateVar}`;
      const restUnchanged =
        allVars.length > 1 ? ` /\\ UNCHANGED <<${allVars.slice(1).join(", ")}>>` : "";
      disjuncts.push(`(${fromGuard} /\\ ${nextVal}${restUnchanged})`);
    }
    actionDefs.push(`${actName} ==\n  ${disjuncts.join("\n  \\/ ")}`);
  }

  const nextExpr = actionNames.length > 0 ? actionNames.join(" \\/ ") : `UNCHANGED <<${allVars.join(", ")}>>`;
  const initLines = [`  /\\ ${stateVar} = ${JSON.stringify(initState)}`];
  for (const k of contextVars) {
    const v = machineJson.context[k];
    const tlaLit =
      typeof v === "boolean"
        ? (v ? "TRUE" : "FALSE")
        : typeof v === "number" || typeof v === "string"
          ? JSON.stringify(v)
          : "0";
    initLines.push(`  /\\ ${sanitizeTlaIdent(k, "ctx")} = ${tlaLit}`);
  }

  const tla = [
    `---- MODULE ${moduleName} ----`,
    `EXTENDS Integers, Sequences, FiniteSets`,
    ``,
    `VARIABLES ${allVars.join(", ")}`,
    ``,
    `States == {${stateLiterals}}`,
    ``,
    `TypeOK == ${stateVar} \\in States`,
    ``,
    `Init ==`,
    ...initLines,
    ``,
    ...actionDefs.flatMap((d) => [d, ""]),
    `Next == ${nextExpr}`,
    ``,
    `Spec == Init /\\ [][Next]_<<${allVars.join(", ")}>>`,
    `====`,
    ``,
  ].join("\n");

  const cfg = [
    `SPECIFICATION Spec`,
    `INVARIANT TypeOK`,
    `CHECK_DEADLOCK FALSE`,
    ``,
  ].join("\n");

  return { moduleName, tla, cfg, structure };
}
