import Icon from "../ui/Icon.jsx";

export default function SearchEntityPanel({
  eyebrow,
  title,
  count,
  modifier,
  sortTriggerProps,
  sortButtonProps,
  children,
}) {
  return (
    <section
      className={
        "hs-search-section " +
        "hs-search-discovery-panel " +
        modifier
      }
    >
      <div className="hs-search-section__heading">
        <div>
          <span>{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <div className="hs-search-section__count-tools"><strong>{count}</strong><button {...sortButtonProps} style={{ display: "grid", placeItems: "center", width: 24, height: 24, minWidth: 24, minHeight: 24, padding: 0, margin: 0, border: "0", borderRadius: "0", outline: "0", background: "transparent", boxShadow: "none", color: "#75b8d0", fontSize: "22px", fontWeight: 700, lineHeight: "20px", transform: "translateY(-7px)", cursor: "pointer" }}>⋮</button></div>
      </div>
      <div className="hs-search-entity-grid hs-sortable-block" {...sortTriggerProps}>
        {children}
      </div>
    </section>
  );
}
