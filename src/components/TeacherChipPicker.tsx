import type { ChangeEvent, KeyboardEvent } from "react";
import type { CrmUser } from "../types/crm";

type TeacherChipPickerProps = {
  teachers: CrmUser[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  lockedIds?: string[];
  label?: string;
  emptyText?: string;
};

export const TeacherChipPicker = ({
  teachers,
  selectedIds,
  onChange,
  disabled,
  lockedIds = [],
  label = "Sorumlu öğretmenler",
  emptyText = "Henüz öğretmen seçilmedi.",
}: TeacherChipPickerProps) => {
  const selectedSet = new Set(selectedIds);
  const lockedSet = new Set(lockedIds.filter(Boolean));
  const selectedTeachers = teachers.filter((teacher) => selectedSet.has(teacher.id));
  const availableTeachers = teachers.filter((teacher) => !selectedSet.has(teacher.id));

  const removeTeacher = (id: string) => {
    if (disabled || lockedSet.has(id)) {
      return;
    }
    onChange(selectedIds.filter((item) => item !== id));
  };

  const addTeacher = (id: string) => {
    const nextId = String(id || "").trim();
    if (!nextId || disabled || selectedSet.has(nextId)) {
      return;
    }
    onChange([...selectedIds, nextId]);
  };

  const handleSelect = (event: ChangeEvent<HTMLSelectElement>) => {
    const id = event.target.value;
    event.target.selectedIndex = 0;
    addTeacher(id);
  };

  const stopEnterSubmit = (event: KeyboardEvent<HTMLSelectElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <div className="teacher-chip-picker">
      <p className="teacher-chip-label">{label}</p>
      {teachers.length === 0 ? (
        <p className="subtext">Bu şubede öğretmen yok.</p>
      ) : (
        <>
          <div className="teacher-chip-list">
            {selectedTeachers.length === 0 ? (
              <span className="teacher-chip-empty">{emptyText}</span>
            ) : (
              selectedTeachers.map((teacher) => {
                const locked = lockedSet.has(teacher.id);
                return (
                  <span key={teacher.id} className="teacher-chip">
                    <span>
                      {teacher.displayName}
                      <small> @{teacher.username}</small>
                    </span>
                    {locked ? null : (
                      <button
                        type="button"
                        aria-label={`${teacher.displayName} öğretmenini kaldır`}
                        disabled={disabled}
                        onClick={() => removeTeacher(teacher.id)}
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })
            )}
          </div>
          {availableTeachers.length > 0 ? (
            <label className="teacher-chip-add">
              Öğretmen ekle
              <select
                key={selectedIds.join("|") || "empty"}
                defaultValue=""
                disabled={disabled}
                onKeyDown={stopEnterSubmit}
                onChange={handleSelect}
              >
                <option value="">Seçin…</option>
                {availableTeachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.displayName} (@{teacher.username})
                  </option>
                ))}
              </select>
            </label>
          ) : selectedTeachers.length > 0 ? (
            <p className="subtext">Bu şubedeki tüm öğretmenler eklendi.</p>
          ) : null}
        </>
      )}
    </div>
  );
};
