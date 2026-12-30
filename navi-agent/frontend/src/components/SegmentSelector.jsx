import React, { useState, useEffect, useRef } from "react";
import { SEGMENT_CONFIGS } from "../constants/segments";
import "./SegmentSelector.scss";

export default function SegmentSelector({
  activeSegment = "",
  activeSubSegment = "",
  onSelectSegment,
  onSelectSubSegment,
  showSubSegments = true,
  disabled = false,
  compact = false,
  useDropdown = false,
  className = "",
}) {
  const [openMenu, setOpenMenu] = useState(null); // null | "category" | "subcategory"
  const dropdownContainerRef = useRef(null);

  useEffect(() => {
    if (disabled && openMenu) {
      setOpenMenu(null);
    }
  }, [disabled, openMenu]);

  useEffect(() => {
    if (!openMenu) return;

    const handleOutsideClick = (e) => {
      if (dropdownContainerRef.current && !dropdownContainerRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  const currentConfig = activeSegment
    ? SEGMENT_CONFIGS.find(s => s.key === activeSegment) || null
    : null;

  const handleSegmentChange = (segmentKey) => {
    if (disabled || segmentKey === activeSegment) return;
    const targetConfig = SEGMENT_CONFIGS.find(s => s.key === segmentKey);
    const defaultSub = targetConfig?.subSegments?.[0]?.label || "";
    if (onSelectSegment) {
      onSelectSegment(segmentKey, defaultSub);
    }
  };

  const handleSubSegmentChange = (subLabel) => {
    if (disabled || subLabel === activeSubSegment) return;
    if (onSelectSubSegment) {
      onSelectSubSegment(subLabel);
    }
  };

  const renderCustomDropdown = ({
    menuKey,
    label,
    value,
    placeholder,
    options,
    isDisabled,
    onSelect,
  }) => {
    const isOpen = openMenu === menuKey && !isDisabled;
    const selectedOption = options.find((opt) => opt.value === value) || null;
    const displayText = selectedOption ? selectedOption.label : placeholder;

    return (
      <div className="segment-dropdown-group">
        <label className="segment-dropdown-label">{label}</label>
        <div className={`segment-custom-dropdown ${isOpen ? "open" : ""}`}>
          <button
            type="button"
            className="segment-dropdown-trigger"
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            disabled={isDisabled}
            onClick={() => {
              if (isDisabled) return;
              setOpenMenu((prev) => (prev === menuKey ? null : menuKey));
            }}
          >
            <span className={`segment-dropdown-value ${!selectedOption ? "is-placeholder" : ""}`}>
              {displayText}
            </span>
            <svg
              className="segment-dropdown-chevron"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {isOpen && (
            <div className="segment-dropdown-menu" role="listbox" aria-label={label}>
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className={`segment-dropdown-option ${!value ? "active" : ""}`}
                onClick={() => {
                  onSelect("");
                  setOpenMenu(null);
                }}
              >
                <span className="segment-dropdown-opt-label">{placeholder}</span>
              </button>
              {options.map((opt) => {
                const isSelected = value === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`segment-dropdown-option ${isSelected ? "active" : ""}`}
                    onClick={() => {
                      onSelect(opt.value);
                      setOpenMenu(null);
                    }}
                  >
                    <span className="segment-dropdown-opt-label">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Dropdown mode — custom accessible dropdown matching Naavi flow patterns
  if (useDropdown) {
    const categoryOptions = SEGMENT_CONFIGS.map((seg) => ({
      value: seg.key,
      label: seg.label,
    }));

    const subCategoryOptions = (currentConfig?.subSegments || []).map((sub) => ({
      value: sub.label,
      label: sub.label,
    }));

    return (
      <div
        ref={dropdownContainerRef}
        className={`segment-selector-container dropdown-mode ${className}`}
      >
        <div className="segment-dropdown-row">
          {renderCustomDropdown({
            menuKey: "category",
            label: "Content Category",
            value: activeSegment || "",
            placeholder: "Select Category",
            options: categoryOptions,
            isDisabled: disabled,
            onSelect: handleSegmentChange,
          })}

          {showSubSegments &&
            renderCustomDropdown({
              menuKey: "subcategory",
              label: "Sub-Category",
              value: activeSubSegment || "",
              placeholder: !activeSegment ? "Select Category first" : "Select Sub-Category",
              options: subCategoryOptions,
              isDisabled: disabled || !activeSegment || subCategoryOptions.length === 0,
              onSelect: handleSubSegmentChange,
            })}
        </div>
      </div>
    );
  }

  // Pill mode (original)
  return (
    <div className={`segment-selector-container ${compact ? "compact" : ""} ${className}`}>
      <div className="segment-pills-row">
        {SEGMENT_CONFIGS.map((seg) => {
          const isActive = seg.key === activeSegment;
          const displayLabel = compact ? (seg.shortLabel || seg.label) : seg.label;
          return (
            <button
              key={seg.key}
              type="button"
              className={`segment-pill ${isActive ? "active" : ""}`}
              onClick={() => handleSegmentChange(seg.key)}
              disabled={disabled}
              title={seg.description}
            >
              <span className="segment-pill-label">{displayLabel}</span>
            </button>
          );
        })}
      </div>

      {showSubSegments && currentConfig?.subSegments?.length > 0 && (
        <div className="subsegment-pills-row">
          <span className="subsegment-label-prefix">Sub-Category:</span>
          {currentConfig.subSegments.map((sub) => {
            const isSubActive =
              activeSubSegment === sub.label ||
              activeSubSegment === sub.key ||
              (!activeSubSegment && sub === currentConfig.subSegments[0]);
            return (
              <button
                key={sub.key}
                type="button"
                className={`subsegment-pill ${isSubActive ? "active" : ""}`}
                onClick={() => handleSubSegmentChange(sub.label)}
                disabled={disabled}
              >
                {sub.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
