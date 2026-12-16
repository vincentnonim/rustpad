import { useCallback, useEffect } from "react";
import useLocalStorageState from "use-local-storage-state";

/** A document opened in this browser, kept in localStorage. */
export type RecentDocument = {
  id: string;
  /** Name given by the user, local to this browser. */
  name?: string;
  /** First line of the document, as last seen in this browser. */
  title?: string;
  /** Last time the document was opened, in milliseconds since the epoch. */
  lastOpened: number;
};

const maxDocuments = 30;

/** Display label of a document: its name, else its first line, else its ID. */
export function documentLabel(doc: RecentDocument) {
  return doc.name || doc.title || doc.id;
}

/** First non-empty line of a text, shortened, used as a document title. */
export function titleFromText(text: string) {
  const line = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!line) return undefined;
  return line.length > 60 ? line.slice(0, 59) + "…" : line;
}

/**
 * List of documents recently opened in this browser, most recent first. The
 * current document is added to the list (or moved to the top) when opened.
 */
function useRecentDocuments(currentId: string) {
  const [documents, setDocuments] = useLocalStorageState<RecentDocument[]>(
    "recentDocuments",
    { defaultValue: [] },
  );

  useEffect(() => {
    setDocuments((docs) => {
      const existing = docs.find((doc) => doc.id === currentId);
      const others = docs.filter((doc) => doc.id !== currentId);
      return [
        { ...existing, id: currentId, lastOpened: Date.now() },
        ...others,
      ].slice(0, maxDocuments);
    });
  }, [currentId, setDocuments]);

  const update = useCallback(
    (id: string, changes: Partial<Omit<RecentDocument, "id">>) =>
      setDocuments((docs) =>
        docs.map((doc) => (doc.id === id ? { ...doc, ...changes } : doc)),
      ),
    [setDocuments],
  );

  const remove = useCallback(
    (id: string) => setDocuments((docs) => docs.filter((doc) => doc.id !== id)),
    [setDocuments],
  );

  return { documents, update, remove };
}

export default useRecentDocuments;
