import { select } from "d3-selection";

export type CheckboxControlSpec = {
  kind: "checkbox";
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export type NumberControlSpec = {
  kind: "number";
  id: string;
  label: string;
  value: number;
  min?: number;
  onChange: (value: number) => void;
};

export type SelectControlSpec = {
  kind: "select";
  id: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
};

export type ChipItem = {
  key: string;
  label: string;
};

export type ChipsControlSpec = {
  kind: "chips";
  id: string;
  label: string;
  items: ChipItem[];
  onRemove: (key: string) => void;
};

export type ControlSpec =
  | CheckboxControlSpec
  | NumberControlSpec
  | SelectControlSpec
  | ChipsControlSpec;

export function parsePositiveInt(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(1, parsed);
}

export function renderEmptyState(
  container: HTMLElement,
  message: string,
): void {
  container.replaceChildren();
  select(container).append("p").attr("class", "empty-state").text(message);
}

export function onActivateKey(e: KeyboardEvent, handler: () => void): void {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    handler();
  }
}

export function createDataTable(container: HTMLElement, labels: string[]) {
  const table = select(container).append("table").classed("data-table", true);
  table
    .append("thead")
    .append("tr")
    .selectAll("th")
    .data(labels)
    .join("th")
    .text((d) => d);
  return table;
}

const activeSpecs = new WeakMap<HTMLElement, Map<string, ControlSpec>>();

function controlsSignature(specs: ControlSpec[]): string {
  return specs
    .map((s) =>
      s.kind === "select"
        ? `${s.kind}:${s.id}:${s.options.join(",")}`
        : `${s.kind}:${s.id}`,
    )
    .join("|");
}

function renderChips(
  groupEl: HTMLElement,
  spec: ChipsControlSpec,
  specMap: Map<string, ControlSpec>,
) {
  select(groupEl)
    .selectAll<HTMLButtonElement, ChipItem>("button.chip")
    .data(spec.items, (d) => d.key)
    .join("button")
    .attr("type", "button")
    .attr("class", "chip")
    .attr("title", (d) => `Remove ${d.label} from exclusions`)
    .text((d) => `${d.label} ×`)
    .on("click", (_, d) => {
      const current = specMap.get(spec.id);
      if (current?.kind === "chips") current.onRemove(d.key);
    });
}

function buildControls(
  container: HTMLElement,
  specs: ControlSpec[],
  specMap: Map<string, ControlSpec>,
) {
  container.replaceChildren();
  const root = select(container);

  for (const spec of specs) {
    switch (spec.kind) {
      case "checkbox": {
        root.append("label").attr("for", spec.id).text(spec.label);
        root
          .append("input")
          .attr("id", spec.id)
          .attr("type", "checkbox")
          .property("checked", spec.checked)
          .on("change", (e) => {
            const input = e.currentTarget as HTMLInputElement;
            const current = specMap.get(spec.id);
            if (current?.kind === "checkbox") current.onChange(input.checked);
          });
        break;
      }
      case "number": {
        root.append("label").attr("for", spec.id).text(spec.label);
        root
          .append("input")
          .attr("id", spec.id)
          .attr("type", "number")
          .attr("min", spec.min ?? 1)
          .property("value", spec.value)
          .on("change", (e) => {
            const input = e.currentTarget as HTMLInputElement;
            const current = specMap.get(spec.id);
            if (current?.kind !== "number") return;
            const parsed = parsePositiveInt(input.value, current.value);
            const value =
              current.min !== undefined
                ? Math.max(current.min, parsed)
                : parsed;
            input.value = String(value);
            current.onChange(value);
          });
        break;
      }
      case "select": {
        if (spec.label) {
          root.append("label").attr("for", spec.id).text(spec.label);
        }
        const sel = root
          .append("select")
          .attr("id", spec.id)
          .attr("aria-label", spec.ariaLabel ?? null)
          .on("change", (e) => {
            const el = e.currentTarget as HTMLSelectElement;
            const current = specMap.get(spec.id);
            if (current?.kind === "select") current.onChange(el.value);
          });
        sel
          .selectAll("option")
          .data(spec.options)
          .join("option")
          .attr("value", (v) => v)
          .property("selected", (v) => v == spec.value)
          .text((v) => v);
        break;
      }
      case "chips": {
        const group = root
          .append("div")
          .attr("id", spec.id)
          .attr("class", "chips-group")
          .attr("role", "group")
          .attr("aria-label", spec.label);
        group.append("span").attr("class", "chips-label").text(spec.label);
        const list = group
          .append("span")
          .attr("data-chips-list", spec.id)
          .node() as HTMLElement;
        renderChips(list, spec, specMap);
        break;
      }
    }
  }
}

export function syncViewControls(
  container: HTMLElement,
  specs: ControlSpec[],
): void {
  let specMap = activeSpecs.get(container);
  if (!specMap) {
    specMap = new Map();
    activeSpecs.set(container, specMap);
  }
  specMap.clear();
  for (const spec of specs) {
    specMap.set(spec.id, spec);
  }

  const nextSig = controlsSignature(specs);
  if (container.dataset.controlsKey !== nextSig) {
    container.dataset.controlsKey = nextSig;
    buildControls(container, specs, specMap);
    return;
  }

  // Update control values in place to preserve focus on active inputs.
  for (const spec of specs) {
    switch (spec.kind) {
      case "checkbox": {
        const el = container.querySelector<HTMLInputElement>(`#${spec.id}`);
        if (el) el.checked = spec.checked;
        break;
      }
      case "number": {
        const el = container.querySelector<HTMLInputElement>(`#${spec.id}`);
        if (el && el.value !== String(spec.value)) {
          el.value = String(spec.value);
        }
        break;
      }
      case "select": {
        const el = container.querySelector<HTMLSelectElement>(`#${spec.id}`);
        if (el && el.value !== spec.value) {
          el.value = spec.value;
        }
        break;
      }
      case "chips": {
        const list = container.querySelector<HTMLElement>(
          `[data-chips-list="${spec.id}"]`,
        );
        if (list) renderChips(list, spec, specMap);
        break;
      }
    }
  }
}
