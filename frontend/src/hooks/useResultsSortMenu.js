import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";


export default function useResultsSortMenu() {
  const [
    menu,
    setMenu,
  ] = useState(
    null,
  );

  const closeMenu =
    useCallback(
      () => {
        setMenu(null);
      },
      [],
    );  const closeMenu =
    useCallback(
      () => {
        clearLongPress();

        setMenu(
          null,
        );
      },
      [
        clearLongPress,
      ],
    );


  const getSortButtonProps =
    useCallback(
      (targetKey = "default") => ({
        type: "button",
        className: "hs-sort-menu-dots",
        "aria-label": "Sort this block",
        title: "Sort",
        onClick: (event) => {
          event.preventDefault();
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          const menuWidth = Math.min(260, Math.max(220, window.innerWidth - 24));
          const left = Math.min(
            Math.max(12, rect.right - menuWidth),
            Math.max(12, window.innerWidth - menuWidth - 12),
          );
          const estimatedMenuHeight = 300;
          const top = rect.bottom + estimatedMenuHeight <= window.innerHeight - 12
            ? rect.bottom + 6
            : Math.max(12, rect.top - estimatedMenuHeight - 6);
          setMenu({
            targetKey,
            mode: "desktop",
            x: left,
            y: top,
          });
        },
      }),
      [],
    );

  // Intentionally no row-level context-menu or long-press handlers.
  // Sorting is available exclusively through the explicit sort control.


  return {
    menu,
    closeMenu,
    getSortButtonProps,
  };
}
