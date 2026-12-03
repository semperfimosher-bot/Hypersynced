import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";


const LONG_PRESS_MS = 520;
const MOVE_LIMIT = 12;


function shouldIgnoreTarget(
  target,
) {
  if (
    !(target instanceof Element)
  ) {
    return false;
  }

  return Boolean(
    target.closest(
      [
        "a",
        "input",
        "select",
        "textarea",
        "[role='menu']",
        "[data-sort-menu-ignore]",
        ".track-action-menu",
        ".library-modal",
      ].join(","),
    ),
  );
}


export default function useResultsSortMenu() {
  const [
    menu,
    setMenu,
  ] = useState(
    null,
  );

  const timerRef =
    useRef(null);

  const pointerRef =
    useRef(null);

  const suppressClickRef =
    useRef(false);


  const clearLongPress =
    useCallback(
      () => {
        if (
          timerRef.current
        ) {
          window.clearTimeout(
            timerRef.current,
          );

          timerRef.current =
            null;
        }

        pointerRef.current =
          null;
      },
      [],
    );


  const closeMenu =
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


  useEffect(() => {
    return () => {
      clearLongPress();
    };
  }, [
    clearLongPress,
  ]);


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

  const getTriggerProps =
    useCallback(
      (targetKey = "default") => ({
        onContextMenuCapture:
          (event) => {
            if (
              shouldIgnoreTarget(
                event.target,
              )
            ) {
              return;
            }

            event.preventDefault();

            clearLongPress();

            setMenu({
              targetKey,
              mode:
                "desktop",

              x:
                event.clientX,

              y:
                event.clientY,
            });
          },


        onPointerDownCapture:
          (event) => {
            if (
              event.pointerType !==
                "touch" ||
              shouldIgnoreTarget(
                event.target,
              )
            ) {
              return;
            }

            clearLongPress();

            const x =
              event.clientX;

            const y =
              event.clientY;

            pointerRef.current = {
              pointerId:
                event.pointerId,

              x,
              y,
            };

            timerRef.current =
              window.setTimeout(
                () => {
                  suppressClickRef.current =
                    true;

                  setMenu({
                    targetKey,
                    mode:
                      "mobile",

                    x,
                    y,
                  });

                  timerRef.current =
                    null;

                  window.setTimeout(
                    () => {
                      suppressClickRef.current =
                        false;
                    },
                    800,
                  );
                },
                LONG_PRESS_MS,
              );
          },


        onPointerMoveCapture:
          (event) => {
            const pointer =
              pointerRef.current;

            if (
              !pointer ||
              pointer.pointerId !==
                event.pointerId
            ) {
              return;
            }

            if (
              Math.abs(
                event.clientX -
                  pointer.x,
              ) >
                MOVE_LIMIT ||
              Math.abs(
                event.clientY -
                  pointer.y,
              ) >
                MOVE_LIMIT
            ) {
              clearLongPress();
            }
          },


        onPointerUpCapture:
          clearLongPress,

        onPointerCancelCapture:
          clearLongPress,


        onClickCapture:
          (event) => {
            if (
              !suppressClickRef.current
            ) {
              return;
            }

            suppressClickRef.current =
              false;

            event.preventDefault();
            event.stopPropagation();
          },
      }),
      [
        clearLongPress,
      ],
    );


  return {
    menu,
    closeMenu,
    getTriggerProps,
    getSortButtonProps,
  };
}
