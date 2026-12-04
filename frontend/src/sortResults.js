export const RESULTS_SORT_OPTIONS = [
  { value: "alphabetical", label: "Alphabetical" },
  { value: "smart", label: "Smart" },
  { value: "ranked", label: "Recommended" },
  { value: "albums", label: "Albums" },
  { value: "artists", label: "Artists" },
  { value: "recentlyAdded", label: "Recently Added" },
];


function sortText(
  value,
) {
  return String(
    value ?? "",
  )
    .trim()
    .toLocaleLowerCase();
}


function itemTitle(
  item,
) {
  return (
    item?.title ??
    item?.name ??
    item?.username ??
    item?.artist ??
    ""
  );
}


function compareText(
  left,
  right,
) {
  return sortText(
    left,
  ).localeCompare(
    sortText(
      right,
    ),
    undefined,
    {
      numeric: true,
      sensitivity: "base",
    },
  );
}


export function sortResultItems(
  items,
  mode = "alphabetical",
) {
  const source =
    Array.isArray(items)
      ? items
      : [];

  if (mode === "ranked") return source;

  const indexed =
    source.map(
      (
        item,
        index,
      ) => ({
        item,
        index,
      }),
    );

  if (mode === "smart" || mode === "recent" || mode === "librarySmart" || mode === "recentlyAdded") {
    if (mode === "recentlyAdded") {
      return [...indexed]
        .sort((left, right) => {
          const aTime = Date.parse(left.item?.added_at ?? left.item?.library_added_at ?? left.item?.created_at ?? "") || 0;
          const bTime = Date.parse(right.item?.added_at ?? right.item?.library_added_at ?? right.item?.created_at ?? "") || 0;
          return bTime - aTime || left.index - right.index;
        })
        .map(({ item }) => item);
    }
    return [...indexed]
      .sort((left, right) => {
        const aTime = Date.parse(left.item?.last_played_at ?? left.item?.lastPlayedAt ?? "") || null;
        const bTime = Date.parse(right.item?.last_played_at ?? right.item?.lastPlayedAt ?? "") || null;
        if (aTime === null && bTime === null) return left.index - right.index;
        if (aTime === null) return 1;
        if (bTime === null) return -1;
        return bTime - aTime || left.index - right.index;
      })
      .map(({ item }) => item);
  }

  indexed.sort(
    (
      left,
      right,
    ) => {
      const a =
        left.item;

      const b =
        right.item;

      if (mode === "albums") {
        const albumOrder =
          compareText(
            a?.album,
            b?.album,
          );

        if (
          albumOrder !== 0
        ) {
          return albumOrder;
        }

        const artistOrder =
          compareText(
            a?.artist ??
              a?.owner_username,
            b?.artist ??
              b?.owner_username,
          );

        if (
          artistOrder !== 0
        ) {
          return artistOrder;
        }
      }

      if (mode === "artists") {
        const artistOrder = compareText(a?.artist ?? a?.artists ?? a?.artist_name ?? a?.owner_username, b?.artist ?? b?.artists ?? b?.artist_name ?? b?.owner_username);
        if (artistOrder !== 0) return artistOrder;
      }

      if (
        mode === "alphabetical" ||
        mode === "albums" ||
        mode === "artists"
      ) {
        const titleOrder =
          compareText(
            itemTitle(
              a,
            ),
            itemTitle(
              b,
            ),
          );

        if (
          titleOrder !== 0
        ) {
          return titleOrder;
        }
      }

      return (
        left.index -
        right.index
      );
    },
  );

  return indexed.map(
    ({ item }) =>
      item,
  );
}
