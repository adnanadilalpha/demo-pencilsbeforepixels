"use client";

import { RichTextContent } from "@/components/cms/RichTextContent";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  LineChart,
  Minus,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { EvidenceLineChart } from "@/components/charts/EvidenceLineChart";
import {
  DISTRICT_LEGEND_COLOR,
  EvidenceLegendRow,
  EvidenceLegendSwatch,
  StateBenchmarkLegendRow,
} from "@/components/charts/EvidenceChartLegend";
import { EvidenceScatterChart } from "@/components/charts/EvidenceScatterChart";
import {
  EvidenceDistrictList,
  EvidenceDistrictSelect,
} from "@/components/evidence/EvidenceDistrictSelect";
import { EvidenceGradeSelect } from "@/components/evidence/EvidenceGradeSelect";
import { EvidenceEquityRankings } from "@/components/evidence/EvidenceEquityRankings";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  DistrictOption,
  EvidenceBootstrap,
  EvidencePanelResponse,
  EvidenceSubject,
  EvidenceView,
  PerformancePanelData,
  StudentGroup,
} from "@/lib/evidence/types";
import { colorForDistrictIndex } from "@/lib/evidence/builders";
import { formatSchoolYear } from "@/lib/evidence/chart-utils";
import {
  fetchCachedDistricts,
  fetchCachedEvidencePanel,
  fetchCachedSchoolYears,
  getClientEvidenceBootstrap,
} from "@/lib/evidence/fetch-client";
import { useSection } from "@/lib/cms/hooks";
import { cn } from "@/lib/utils";

const SUBJECTS: { id: EvidenceSubject; label: string }[] = [
  { id: "math", label: "Mathematics" },
  { id: "english", label: "English Language Arts" },
];

function useNebraskaCopy() {
  const nebraska = useSection("evidence.nebraska");

  return {
    title: (nebraska.title as string) ?? "Nebraska",
    subtitle:
      (nebraska.subtitle as string) ??
      "Average scale score trends by district, grade, and student group",
  };
}


function isLinePanel(
  panel: EvidencePanelResponse,
): panel is PerformancePanelData {
  return panel.panelType === "line";
}

export function EvidenceExplorer({ bootstrap }: { bootstrap: EvidenceBootstrap }) {
  const copy = useNebraskaCopy();
  const defaults = useMemo(
    () => ({
      view: "performance" as EvidenceView,
      subject: "math" as EvidenceSubject,
      grades: ["03"] as string[],
      studentGroup: "all" as StudentGroup,
      includeState: true,
      selectedDistrictIds: [] as string[],
      schoolYear: bootstrap.defaultSchoolYear,
    }),
    [bootstrap.defaultSchoolYear],
  );

  const [view, setView] = useState<EvidenceView>(defaults.view);
  const [subject, setSubject] = useState<EvidenceSubject>(defaults.subject);
  const [selectedGrades, setSelectedGrades] = useState<string[]>(
    defaults.grades,
  );
  const [studentGroup, setStudentGroup] = useState<StudentGroup>(
    defaults.studentGroup,
  );
  const [includeState, setIncludeState] = useState(defaults.includeState);
  const [showCombinedGender, setShowCombinedGender] = useState(true);
  const [selectedDistrictIds, setSelectedDistrictIds] = useState<string[]>(
    defaults.selectedDistrictIds,
  );
  const [equityHighlightIds, setEquityHighlightIds] = useState<string[]>([]);
  const [equityDistricts, setEquityDistricts] = useState<DistrictOption[]>([]);
  const [schoolYear, setSchoolYear] = useState(defaults.schoolYear);
  const [schoolYears, setSchoolYears] = useState(bootstrap.schoolYears);
  const [allDistricts, setAllDistricts] = useState(bootstrap.allDistricts);
  const [panel, setPanel] = useState<EvidencePanelResponse>(bootstrap.performance);
  const [evidenceVersion, setEvidenceVersion] = useState(bootstrap.version);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;

    getClientEvidenceBootstrap(bootstrap)
      .then((next) => {
        if (cancelled) return;
        setEvidenceVersion(next.version);
        setAllDistricts(next.allDistricts);
        setSchoolYears(next.schoolYears);
        setPanel(next.performance);
        setSchoolYear((current) =>
          !next.schoolYears.includes(current) ? next.defaultSchoolYear : current,
        );
      })
      .catch(() => {
        // Keep server-rendered bootstrap on cache errors.
      });

    return () => {
      cancelled = true;
    };
  }, [bootstrap]);

  useEffect(() => {
    if (!evidenceVersion) return;

    void Promise.all([
      fetchCachedDistricts(evidenceVersion, subject, studentGroup),
      fetchCachedSchoolYears(
        evidenceVersion,
        subject,
        "nebraska",
        studentGroup,
      ),
    ]).then(([districts, years]) => {
      setAllDistricts(districts);
      const districtIds = new Set(districts.map((district) => district.id));
      setSelectedDistrictIds((current) =>
        current.filter((id) => districtIds.has(id)),
      );
      if (years.length > 0) {
        setSchoolYears(years);
        setSchoolYear((current) =>
          years.includes(current) ? current : (years[years.length - 1] as string),
        );
      }
    });
  }, [evidenceVersion, subject, studentGroup]);

  const fetchPanel = useCallback(
    async (
      nextView: EvidenceView,
      nextSubject: EvidenceSubject,
      nextGrades: string[],
      nextDistrictIds: string[],
      nextEquityHighlightIds: string[],
      nextIncludeState: boolean,
      nextStudentGroup: StudentGroup,
      nextSchoolYear: string,
    ) => {
      const params = new URLSearchParams({
        tab: "nebraska",
        view: nextView,
        subject: nextSubject,
        grade: nextGrades[0] ?? "03",
        grades: nextGrades.join(","),
        includeState: String(nextIncludeState),
        includeDistrictAvg: "true",
        studentGroup: nextStudentGroup,
        schoolYear: nextSchoolYear,
        schoolIds: "",
        districtIds:
          nextView === "equity"
            ? nextEquityHighlightIds.join(",")
            : nextDistrictIds.join(","),
      });

      const response = await fetchCachedEvidencePanel(evidenceVersion, params);
      if (!response) return;
      const data = response;
      setPanel(data);
      if (data.panelType === "equity") {
        setEquityDistricts(data.availableDistricts);
      }
    },
    [evidenceVersion],
  );

  useEffect(() => {
    if (!evidenceVersion) return;

    startTransition(() => {
      void fetchPanel(
        view,
        subject,
        selectedGrades,
        selectedDistrictIds,
        equityHighlightIds,
        includeState,
        studentGroup,
        schoolYear,
      );
    });
  }, [
    view,
    subject,
    selectedGrades,
    selectedDistrictIds,
    equityHighlightIds,
    includeState,
    studentGroup,
    schoolYear,
    fetchPanel,
    evidenceVersion,
  ]);

  const handleClearFilters = () => {
    setSubject(defaults.subject);
    setSelectedGrades(defaults.grades);
    setStudentGroup(defaults.studentGroup);
    setIncludeState(defaults.includeState);
    setShowCombinedGender(true);
    setSelectedDistrictIds([]);
    setEquityHighlightIds([]);
    setSchoolYear(bootstrap.defaultSchoolYear);
  };

  const selectedDistricts = useMemo(
    () =>
      selectedDistrictIds.map((id, index) => ({
        id,
        name: id,
        color: colorForDistrictIndex(index),
      })),
    [selectedDistrictIds],
  );

  const linePanel = isLinePanel(panel) ? panel : null;
  const displayLinePanel = useMemo(() => {
    if (!linePanel) return null;
    if (studentGroup !== "gender" || showCombinedGender) return linePanel;

    return {
      ...linePanel,
      chart: {
        ...linePanel.chart,
        series: linePanel.chart.series.filter(
          (entry) => !entry.label.includes("M+F Combined"),
        ),
      },
    };
  }, [linePanel, showCombinedGender, studentGroup]);
  const showStateReference =
    includeState &&
    (studentGroup === "gender"
      ? Boolean(
          displayLinePanel?.chart.series.some((series) =>
            series.label.toLowerCase().includes("state"),
          ),
        )
      : Boolean(
          displayLinePanel?.chart.series.some(
            (series) => series.label === "State Average Benchmark",
          ),
        ));

  return (
    <div className="flex w-full min-w-0 flex-col gap-8 lg:gap-12">
      <div>
        <Link
          href="/"
          className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium leading-none text-navy-800 transition-opacity hover:opacity-70"
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          Back
        </Link>
      </div>

      <div className="flex flex-col gap-8">
        <div className="flex min-w-0 flex-col gap-4 border-b border-[#e9e6df] pb-6 sm:pb-8">
          <h1 className="font-display text-[32px] leading-display text-[#18263a] sm:text-[40px] lg:text-[48px]">
            <RichTextContent content={copy.title} inline />
          </h1>
          <RichTextContent
            content={copy.subtitle}
            className="max-w-3xl text-base leading-snug text-[#6b7280] lg:text-lg"
          />
        </div>

        <div className="flex w-full min-w-0 max-w-full flex-col gap-4 sm:w-fit">
              <div className="flex w-full rounded-full border border-gold-500 p-1 sm:w-fit">
                <button
                  type="button"
                  onClick={() => setView("performance")}
                  className={cn(
                    "flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-center text-xs leading-control transition-colors sm:h-10 sm:w-[220px] sm:flex-none sm:px-6 sm:py-0 sm:text-[13px] sm:leading-single sm:whitespace-nowrap xl:w-[240px]",
                    view === "performance"
                      ? "bg-gold-500 font-semibold text-slate-50"
                      : "font-normal text-[#6b7280] hover:text-navy-800",
                  )}
                >
                  <LineChart className="size-3" strokeWidth={2} />
                  Performance Over Time
                </button>
                <button
                  type="button"
                  onClick={() => setView("equity")}
                  className={cn(
                    "flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-center text-xs leading-control transition-colors sm:h-10 sm:w-[220px] sm:flex-none sm:px-6 sm:py-0 sm:text-[13px] sm:leading-single sm:whitespace-nowrap xl:w-[240px]",
                    view === "equity"
                      ? "bg-gold-500 font-semibold text-slate-50"
                      : "font-normal text-[#6b7280] hover:text-navy-800",
                  )}
                >
                  <TrendingUp className="size-3" strokeWidth={1.5} />
                  Equity Analysis
                </button>
              </div>
            </div>

            <div className="grid min-w-0 grid-cols-2 gap-4 sm:gap-6 md:flex md:flex-wrap md:items-end md:gap-x-5 md:gap-y-4 lg:gap-x-6 lg:gap-y-5">
              <FilterField label="Subject">
                <Select
                  value={subject}
                  onValueChange={(value) => setSubject(value as EvidenceSubject)}
                >
                  <SelectTrigger className="text-xs sm:text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SUBJECTS.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FilterField>

              <FilterField label="Grade">
                <EvidenceGradeSelect
                  grades={bootstrap.grades}
                  selectedGrades={selectedGrades}
                  onChange={setSelectedGrades}
                />
              </FilterField>

              {view === "performance" ? (
                <>
                  <FilterField label="Student Group">
                    <ToggleGroup
                      type="single"
                      value={studentGroup}
                      onValueChange={(value) => {
                        if (!value) return;
                        setStudentGroup(value as StudentGroup);
                      }}
                      className="flex h-10 w-full rounded-full border border-navy-500 p-1"
                    >
                      <ToggleGroupItem
                        value="all"
                        className="flex-1 whitespace-nowrap text-xs leading-single sm:text-[13px]"
                      >
                        <span className="sm:hidden">All</span>
                        <span className="hidden sm:inline">All Students</span>
                      </ToggleGroupItem>
                      <ToggleGroupItem
                        value="gender"
                        className="flex-1 whitespace-nowrap text-xs leading-single sm:text-[13px]"
                      >
                        <span className="sm:hidden">Gender</span>
                        <span className="hidden sm:inline">By Gender</span>
                      </ToggleGroupItem>
                    </ToggleGroup>
                  </FilterField>

                  <FilterField label="District">
                    <EvidenceDistrictSelect
                      districts={allDistricts}
                      selectedIds={selectedDistrictIds}
                      onChange={setSelectedDistrictIds}
                      placeholder="Select Districts..."
                    />
                  </FilterField>

                  <FilterCompactGroup>
                    <FilterField label="State" compact>
                      <ToggleGroup
                        type="single"
                        value={includeState ? "on" : "off"}
                        onValueChange={(value) => {
                          if (!value) return;
                          setIncludeState(value === "on");
                        }}
                        className="flex h-10 w-full rounded-full border border-navy-800 p-1 sm:w-auto"
                      >
                        <ToggleGroupItem
                          value="on"
                          className="flex-1 whitespace-nowrap text-xs leading-single sm:w-16 sm:flex-none sm:text-[13px] data-[state=on]:bg-[#16a34a] data-[state=on]:text-slate-50"
                        >
                          ON
                        </ToggleGroupItem>
                        <ToggleGroupItem
                          value="off"
                          className="flex-1 whitespace-nowrap text-xs leading-single sm:w-16 sm:flex-none sm:text-[13px]"
                        >
                          OFF
                        </ToggleGroupItem>
                      </ToggleGroup>
                    </FilterField>
                    <ClearFilterButton onClick={handleClearFilters} />
                  </FilterCompactGroup>
                </>
              ) : (
                <FilterField label="District">
                  <EvidenceDistrictSelect
                    districts={equityDistricts}
                    selectedIds={equityHighlightIds}
                    onChange={setEquityHighlightIds}
                    placeholder="Highlight Districts..."
                    compactLabels
                  />
                </FilterField>
              )}

              {view === "equity" && (
                <FilterField label="School Year">
                  <Select value={schoolYear} onValueChange={setSchoolYear}>
                    <SelectTrigger className="text-xs sm:text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {schoolYears.map((entry) => (
                        <SelectItem key={entry} value={entry}>
                          {formatSchoolYear(entry)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FilterField>
              )}

              {view === "equity" && (
                <div className="col-span-2 md:col-span-1 md:w-auto md:flex-none">
                  <ClearFilterButton onClick={handleClearFilters} />
                </div>
              )}
            </div>
      </div>

      {panel.panelType === "equity" ? (
        <div className={cn("flex flex-col gap-6 lg:gap-8", isPending && "opacity-70")}>
          <p className="max-w-4xl text-sm leading-relaxed text-[#6b7280] sm:text-base">
            Each point represents a district, showing its FRL% and average scale score. Districts{" "}
            <span className="font-medium text-[#16a34a]">above the line</span>{" "}
            are performing better than expected, while those{" "}
            <span className="font-medium text-[#dc2626]">below the line</span>{" "}
            are underperforming.
          </p>

          <div className="flex min-h-0 flex-col rounded-lg bg-slate-50 p-4 shadow-[0_1px_3px_rgba(10,22,40,0.10),0_1px_2px_rgba(10,22,40,0.06)] sm:p-6">
            <div className="mb-5 flex flex-col gap-4 sm:mb-7 sm:gap-6 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex flex-col gap-3 sm:gap-4">
                <h2 className="text-lg leading-display text-[#18263a] lg:text-2xl">
                  {panel.title}
                </h2>
                <p className="text-sm leading-snug text-navy-800 lg:text-base lg:leading-4">
                  {panel.subtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <span className="inline-flex items-center gap-2 rounded-full bg-[#16a34a]/10 px-3 py-1.5 text-xs text-[#16a34a] sm:text-sm">
                  <ArrowUp className="size-3.5" />
                  Above line — Outperforming
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-[#dc2626]/10 px-3 py-1.5 text-xs text-[#dc2626] sm:text-sm">
                  <ArrowDown className="size-3.5" />
                  Below line — Underperforming
                </span>
                <span className="inline-flex items-center gap-2 text-xs text-[#6b7280] sm:text-sm">
                  <Minus className="size-4 rotate-90 text-slate-400" />
                  Expected trend
                </span>
              </div>
            </div>

            <EvidenceScatterChart panel={panel} />
          </div>

          <EvidenceEquityRankings
            overperformers={panel.overperformers}
            underperformers={panel.underperformers}
          />
        </div>
      ) : (
        <div
          className={cn(
            "flex flex-col gap-6 xl:flex-row xl:items-start xl:gap-8",
            isPending && "opacity-70",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col rounded-lg bg-slate-50 p-4 shadow-[0_1px_3px_rgba(10,22,40,0.10),0_1px_2px_rgba(10,22,40,0.06)] sm:p-6">
            <div className="mb-5 flex flex-col gap-3 sm:mb-7 sm:gap-4">
              <h2 className="text-lg leading-display text-[#18263a] lg:text-2xl">
                {displayLinePanel?.chart.title}
              </h2>
              <p className="text-sm leading-snug text-navy-800 lg:text-base lg:leading-4">
                {displayLinePanel?.subtitle}
              </p>
            </div>
            {displayLinePanel && (
              <EvidenceLineChart chart={displayLinePanel.chart} showTooltip />
            )}
          </div>

          <aside className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:flex xl:w-[320px] xl:shrink-0 xl:flex-col xl:gap-8">
            <div className="rounded-lg bg-slate-50 p-4 shadow-[0_1px_3px_rgba(10,22,40,0.10),0_1px_2px_rgba(10,22,40,0.06)] sm:p-6">
              <div className="flex flex-col gap-6 sm:gap-8">
                <div className="flex flex-col gap-4">
                  <h3 className="text-base leading-display text-[#18263a] lg:text-lg">
                    Line Style
                  </h3>
                  <ul className="flex flex-col gap-6">
                    {studentGroup === "gender" ? (
                      <>
                        <LineStyleLegendItem
                          marker="circle"
                          title="Male"
                          subtitle="Solid line"
                        />
                        <LineStyleLegendItem
                          dashArray="2 4"
                          marker="diamond"
                          title="Female"
                          subtitle="Dotted line"
                        />
                        <LineStyleLegendItem
                          dashArray="8 3 2 3"
                          marker="square"
                          title="M+F Combined"
                          subtitle="Weighted average"
                          inactive={!showCombinedGender}
                          actionLabel={showCombinedGender ? "Hide" : "Show"}
                          onAction={() =>
                            setShowCombinedGender((current) => !current)
                          }
                        />
                      </>
                    ) : (
                      <li className="flex items-center gap-6">
                        <EvidenceLegendSwatch
                          color={DISTRICT_LEGEND_COLOR}
                          marker="circle"
                          strokeWidth={2}
                        />
                        <span className="text-base leading-4 text-[#18263a]/70">
                          All Students
                        </span>
                      </li>
                    )}
                  </ul>
                </div>

                {showStateReference && (
                  <div className="flex flex-col gap-4">
                    <h3 className="text-base leading-display text-[#18263a] lg:text-lg">
                      Reference
                    </h3>
                    <StateBenchmarkLegendRow />
                  </div>
                )}
              </div>
            </div>

            {view === "performance" && (
              <div className="flex shrink-0 flex-col rounded-lg bg-slate-50 p-4 shadow-[0_1px_3px_rgba(10,22,40,0.10),0_1px_2px_rgba(10,22,40,0.06)] sm:p-6">
                <div className="mb-4 flex shrink-0 items-center justify-between">
                  <h3 className="text-base font-semibold leading-display text-[#18263a] lg:text-lg">
                    Selected Districts
                  </h3>
                  <span className="flex size-[22px] items-center justify-center rounded-full bg-navy-500 text-sm leading-[14px] text-slate-50">
                    {selectedDistricts.length}
                  </span>
                </div>
                {selectedDistricts.length > 0 ? (
                  <div className="max-h-[200px] overflow-y-auto overscroll-contain pr-1">
                    <EvidenceDistrictList
                      districts={selectedDistricts}
                      onRemove={(id) =>
                        setSelectedDistrictIds((current) =>
                          current.filter((entry) => entry !== id),
                        )
                      }
                    />
                  </div>
                ) : (
                  <p className="text-sm leading-relaxed text-[#6b7280]">
                    No districts selected. Use the District filter to add
                    districts to the chart.
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function LineStyleLegendItem({
  color = DISTRICT_LEGEND_COLOR,
  dashArray,
  marker,
  title,
  subtitle,
  inactive = false,
  actionLabel,
  onAction,
}: {
  color?: string;
  dashArray?: string;
  marker: "circle" | "diamond" | "square";
  title: string;
  subtitle: string;
  inactive?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <li className="flex items-start justify-between gap-3">
      <EvidenceLegendRow
        color={color}
        dashArray={dashArray}
        marker={marker}
        title={title}
        subtitle={subtitle}
        inactive={inactive}
        className="min-w-0 flex-1 gap-6"
      />
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          aria-pressed={!inactive}
          aria-label={`${actionLabel} ${title} lines`}
          className="mt-0.5 shrink-0 rounded-full border border-navy-800/20 px-2.5 py-1 text-[11px] font-semibold leading-none text-navy-800 transition-colors hover:bg-navy-800/5"
        >
          {actionLabel}
        </button>
      ) : null}
    </li>
  );
}

function FilterCompactGroup({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="col-span-2 flex min-w-0 flex-wrap items-end gap-3 sm:flex-nowrap md:w-auto md:flex-none">
      {children}
    </div>
  );
}

function ClearFilterButton({ onClick }: { onClick: () => void }) {
  return (
    <FilterField
      label="Actions"
      compact
      className="md:w-auto md:flex-none [&_label]:invisible [&_label]:pointer-events-none [&_label]:select-none xl:w-auto xl:flex-none"
    >
      <button
        type="button"
        onClick={onClick}
        aria-label="Clear filters"
        className="h-10 w-full whitespace-nowrap rounded-full border border-navy-800 px-6 text-xs font-semibold leading-single text-navy-800 transition-colors hover:bg-paper-200 sm:w-auto sm:text-[13px]"
      >
        Clear
      </button>
    </FilterField>
  );
}

function FilterField({
  label,
  children,
  className,
  compact = false,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        compact
          ? "w-auto min-w-0 flex-none justify-self-start"
          : "w-full min-w-0 md:flex-[1_1_10.5rem] md:max-w-[calc(50%-0.625rem)] lg:flex-[1_1_11rem] lg:max-w-[calc(33.333%-1rem)] xl:max-w-[16rem]",
        className,
      )}
    >
      <Label className="text-sm leading-ui-label text-black sm:leading-single">{label}</Label>
      {children}
    </div>
  );
}
