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
        <div className="hs-search-section__count-tools"><strong>{count}</strong><button {...sortButtonProps} className="hs-sort-menu-dots hs-sort-menu-dots--inline">⋮</button></div>
      </div>
      <div className="hs-search-entity-grid hs-sortable-block" {...sortTriggerProps}>
        {children}
      </div>
    </section>
  );
}
