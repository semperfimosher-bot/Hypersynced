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
        <strong>{count}</strong>
      </div>
      <div className="hs-search-entity-grid hs-sortable-block" {...sortTriggerProps}>
        <button {...sortButtonProps}><Icon name="more-vertical" size={18} /></button>
        {children}
      </div>
    </section>
  );
}
