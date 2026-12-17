import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import type { CrmUser, Lead } from "../types/crm";
import { filterLeadsByLookup, type LeadLookupState } from "../lib/leadLookup";

type LeadOption = {
  value: string;
  label: string;
};

type LeadLookupBarProps = {
  lookup: LeadLookupState;
  leads: Lead[];
  teachers: CrmUser[];
  disabled?: boolean;
  variant?: "form" | "filter";
  showSearch?: boolean;
  leadLabel?: string;
  leadValue?: string;
  onLeadChange?: (value: string) => void;
  emptyLeadOption?: LeadOption;
  extraLeadOptions?: LeadOption[];
  hideLeadSelect?: boolean;
  hideClear?: boolean;
  hideTeacher?: boolean;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onLookupChange: (next: LeadLookupState) => void;
  onClear?: () => void;
};

const RESULT_LIMIT = 12;

export const LeadLookupBar = ({
  lookup,
  leads,
  teachers,
  disabled,
  variant = "filter",
  showSearch = true,
  leadLabel = "Aday",
  leadValue,
  onLeadChange,
  emptyLeadOption,
  extraLeadOptions,
  hideLeadSelect,
  hideClear,
  hideTeacher,
  searchInputRef,
  onLookupChange,
  onClear,
}: LeadLookupBarProps) => {
  const [resultsOpen, setResultsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const showLeadSelect = !hideLeadSelect && Boolean(onLeadChange);
  const selectedLead =
    leadValue && leadValue !== "all" && leadValue !== ""
      ? leads.find((lead) => String(lead.id) === leadValue)
      : undefined;
  const matchedLeads = useMemo(
    () => filterLeadsByLookup(leads, lookup).slice(0, RESULT_LIMIT),
    [leads, lookup],
  );
  const specialOptions = useMemo(() => {
    const items: LeadOption[] = [];
    if (emptyLeadOption) {
      items.push(emptyLeadOption);
    }
    for (const option of extraLeadOptions || []) {
      items.push(option);
    }
    const typed = lookup.draft.trim().toLocaleLowerCase("tr-TR");
    if (!typed) {
      return showLeadSelect ? items.slice(0, 3) : [];
    }
    return items.filter((item) => item.label.toLocaleLowerCase("tr-TR").includes(typed));
  }, [emptyLeadOption, extraLeadOptions, lookup.draft, showLeadSelect]);
  const resultItems = useMemo(
    () => [
      ...specialOptions.map((option) => ({
        key: `opt-${option.value}`,
        value: option.value,
        title: option.label,
        subtitle: "",
      })),
      ...matchedLeads.map((lead) => ({
        key: `lead-${lead.id}`,
        value: String(lead.id),
        title: lead.fullName,
        subtitle: [lead.phone, lead.assignedTeacherName].filter(Boolean).join(" · "),
      })),
    ],
    [matchedLeads, specialOptions],
  );
  const displayValue =
    resultsOpen || lookup.draft ? lookup.draft : selectedLead?.fullName || "";
  const showResultList = resultsOpen && lookup.draft.trim().length > 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [lookup.draft, lookup.teacherId]);

  useEffect(() => {
    if (!resultsOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) {
        setResultsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [resultsOpen]);

  const setInputRef = (node: HTMLInputElement | null) => {
    localInputRef.current = node;
    if (searchInputRef) {
      searchInputRef.current = node;
    }
  };

  const chooseResult = (value: string, title: string) => {
    onLookupChange({
      ...lookup,
      draft: showLeadSelect ? "" : title,
      query: showLeadSelect ? "" : title.trim(),
    });
    onLeadChange?.(value);
    setResultsOpen(false);
  };

  const handleSearchChange = (value: string) => {
    onLookupChange({
      ...lookup,
      draft: value,
      query: value.trim(),
    });
    if (showLeadSelect && selectedLead) {
      onLeadChange?.(emptyLeadOption?.value ?? "");
    }
    setResultsOpen(true);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showResultList || resultItems.length === 0) {
      if (event.key === "Escape") {
        setResultsOpen(false);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % resultItems.length);
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + resultItems.length) % resultItems.length);
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = resultItems[activeIndex];
      if (item) {
        chooseResult(item.value, item.title);
      }
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setResultsOpen(false);
    }
  };

  const handleClear = () => {
    setResultsOpen(false);
    onLookupChange({ draft: "", query: "", teacherId: "all" });
    onLeadChange?.(emptyLeadOption?.value ?? "all");
    onClear?.();
  };

  return (
    <div className={`lead-lookup-bar lead-lookup-bar--${variant}`}>
      {hideTeacher ? null : (
        <label className="lead-lookup-teacher">
          Sorumlu öğretmen
          <select
            value={lookup.teacherId}
            disabled={disabled}
            onChange={(event) =>
              onLookupChange({
                ...lookup,
                teacherId: event.target.value,
              })
            }
          >
            <option value="all">Tüm öğretmenler</option>
            <option value="unassigned">Atanmamış</option>
            {teachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.displayName}
              </option>
            ))}
          </select>
        </label>
      )}

      {showSearch ? (
        <div className="lead-search-combobox" ref={boxRef}>
          <label>
            {showLeadSelect ? leadLabel : "Aday ara"}
            <span className="lead-search-input-wrap">
              <input
                ref={setInputRef}
                type="search"
                role="combobox"
                autoComplete="off"
                placeholder={showLeadSelect ? "Öğrenci adı veya telefon yazın..." : "Ad, telefon..."}
                value={displayValue}
                disabled={disabled}
                aria-expanded={showResultList}
                aria-autocomplete="list"
                onFocus={() => setResultsOpen(true)}
                onChange={(event) => handleSearchChange(event.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              {showResultList ? (
                <div className="lead-search-results" role="listbox">
                  {resultItems.length === 0 ? (
                    <p className="lead-search-empty">Eşleşen aday yok</p>
                  ) : (
                    resultItems.map((item, index) => (
                      <button
                        key={item.key}
                        type="button"
                        role="option"
                        className={`lead-search-result${index === activeIndex ? " is-active" : ""}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => chooseResult(item.value, item.title)}
                      >
                        <strong>{item.title}</strong>
                        {item.subtitle ? <small>{item.subtitle}</small> : null}
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </span>
          </label>
          {showLeadSelect && selectedLead ? (
            <small className="lead-picker-hint">Seçili: {selectedLead.fullName}</small>
          ) : null}
        </div>
      ) : null}

      {hideClear ? null : (
        <button type="button" className="secondary lead-lookup-clear" onClick={handleClear} disabled={disabled}>
          Filtreyi Temizle
        </button>
      )}
    </div>
  );
};
