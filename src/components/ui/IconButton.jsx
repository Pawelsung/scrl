import React from "react";

export function IconButton({
  icon: Icon,
  label,
  showLabel = false,
  variant = "ghost",
  active = false,
  size = 18,
  tooltipSide = "bottom",
  tooltipAlign = "center",
  className = "",
  ...rest
}) {
  const classes = [
    "icon-btn",
    `icon-btn--${variant}`,
    showLabel ? "icon-btn--labeled" : "",
    active ? "is-active" : "",
    className,
  ].filter(Boolean).join(" ");
  const tooltipClasses = [
    "tooltip",
    tooltipSide === "top" ? "tooltip--top" : "",
    tooltipAlign === "end" ? "tooltip--end" : "",
  ].filter(Boolean).join(" ");

  return (
    <button
      type="button"
      className={classes}
      aria-label={showLabel ? undefined : label}
      aria-pressed={active || undefined}
      {...rest}
    >
      <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
      {showLabel ? (
        <span>{label}</span>
      ) : (
        // aria-label already names the control; the tooltip is its visible twin.
        <span className={tooltipClasses} aria-hidden="true">{label}</span>
      )}
    </button>
  );
}
