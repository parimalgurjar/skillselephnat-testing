
import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import "./CustomDropdown.css";

const CustomDropdown = ({
  value,
  onChange,
  options = [],
  placeholder = "Select an option",
  disabled = false,
  className = "",
}) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);

  const dropdownRef = useRef(null);
  const menuRef = useRef(null);

  const selectedOption = options.find(
    (option) => String(option.value) === String(value)
  );

  const updatePosition = useCallback(() => {
    if (!dropdownRef.current) return;

    const rect = dropdownRef.current.getBoundingClientRect();

    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    const estimatedHeight = Math.min(
      options.length * 44 + 12,
      250
    );

    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;

    const openAbove =
      spaceBelow < estimatedHeight + 10 &&
      spaceAbove > spaceBelow;

    const width = rect.width;

    const left = Math.max(
      8,
      Math.min(rect.left, viewportWidth - width - 8)
    );

    const top = openAbove
      ? Math.max(8, rect.top - Math.min(estimatedHeight, spaceAbove - 8))
      : rect.bottom + 6;

    setPosition({
      top,
      left,
      width,
      maxHeight: Math.max(
        100,
        openAbove ? spaceAbove - 12 : spaceBelow - 12
      ),
    });
  }, [options.length]);

  const toggleDropdown = () => {
    if (disabled) return;

    if (open) {
      setOpen(false);
      setPosition(null);
      return;
    }

    updatePosition();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event) => {
      const clickedTrigger =
        dropdownRef.current?.contains(event.target);

      const clickedMenu =
        menuRef.current?.contains(event.target);

      if (!clickedTrigger && !clickedMenu) {
        setOpen(false);
        setPosition(null);
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        setPosition(null);
      }
    };

    const handleScroll = () => {
      updatePosition();
    };

    document.addEventListener(
      "pointerdown",
      handleOutsideClick,
      true
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    window.addEventListener("resize", handleScroll);

    window.addEventListener(
      "scroll",
      handleScroll,
      true
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        handleOutsideClick,
        true
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );

      window.removeEventListener("resize", handleScroll);

      window.removeEventListener(
        "scroll",
        handleScroll,
        true
      );
    };
  }, [open, updatePosition]);

  const handleSelect = (option) => {
    onChange(option.value);
    setOpen(false);
    setPosition(null);
  };

  return (
    <div
      ref={dropdownRef}
      className={`custom-dropdown ${className}`}
    >
      <button
        type="button"
        className={`custom-dropdown-trigger ${
          open ? "is-open" : ""
        }`}
        onClick={toggleDropdown}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <span className={!selectedOption ? "placeholder" : ""}>
          {selectedOption?.label || placeholder}
        </span>

        <ChevronDown
          size={17}
          className={`custom-dropdown-chevron ${
            open ? "rotated" : ""
          }`}
        />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            className="custom-dropdown-menu custom-dropdown-portal"
            role="listbox"
            style={{
              position: "fixed",
              top: `${position.top}px`,
              left: `${position.left}px`,
              width: `${position.width}px`,
              maxHeight: `${position.maxHeight}px`,
              zIndex: 999999,
            }}
          >
            {options.map((option) => {
              const isSelected =
                String(option.value) === String(value);

              return (
                <button
                  type="button"
                  key={option.value}
                  role="option"
                  aria-selected={isSelected}
                  className={`custom-dropdown-option ${
                    isSelected ? "selected" : ""
                  }`}
                  onClick={() => handleSelect(option)}
                >
                  <span>{option.label}</span>

                  {isSelected && (
                    <Check size={16} />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

export default CustomDropdown;
