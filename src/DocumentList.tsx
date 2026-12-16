import {
  Box,
  Flex,
  Heading,
  Icon,
  IconButton,
  Input,
  Stack,
  Text,
  Tooltip,
} from "@chakra-ui/react";
import { useState } from "react";
import { VscClose, VscEdit, VscGist, VscNewFile } from "react-icons/vsc";

import { newDocumentId } from "./useHash";
import { RecentDocument, documentLabel } from "./useRecentDocuments";

export type DocumentListProps = {
  documents: RecentDocument[];
  currentId: string;
  darkMode: boolean;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
};

function openDocument(id: string) {
  window.location.hash = id;
}

/** Ref callback: focuses a new input and selects its text. */
function focusAndSelect(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

/** Documents recently opened in this browser, with a "new document" button. */
function DocumentList({
  documents,
  currentId,
  darkMode,
  onRename,
  onRemove,
}: DocumentListProps) {
  const [renaming, setRenaming] = useState<string>();
  const hoverBg = darkMode ? "#2a2d2e" : "#e8e8e8";
  const activeBg = darkMode ? "#37373d" : "#e4e6f1";

  return (
    <>
      <Flex mt={4} mb={1.5} justify="space-between" align="center">
        <Heading size="sm">Documents</Heading>
        <Tooltip label="New document" fontSize="xs" openDelay={500}>
          <IconButton
            aria-label="New document"
            icon={<Icon as={VscNewFile} />}
            size="xs"
            variant="ghost"
            color="inherit"
            fontSize="md"
            onClick={() => openDocument(newDocumentId())}
          />
        </Tooltip>
      </Flex>
      <Stack spacing={0} fontSize="sm" role="list">
        {documents.map((doc) => {
          const current = doc.id === currentId;
          const opened = new Date(doc.lastOpened).toLocaleString();
          return (
            <Flex
              key={doc.id}
              role="listitem"
              align="center"
              px={1.5}
              py={0.5}
              borderRadius="sm"
              bgColor={current ? activeBg : undefined}
              _hover={{ bgColor: current ? activeBg : hoverBg }}
              cursor={current ? "default" : "pointer"}
              onClick={() =>
                !current && renaming !== doc.id && openDocument(doc.id)
              }
              title={`#${doc.id}, opened ${opened}`}
              aria-current={current ? "page" : undefined}
              sx={{ "&:hover .doc-actions": { visibility: "visible" } }}
            >
              <Icon as={VscGist} color="purple.500" mr={1.5} flexShrink={0} />
              {renaming === doc.id ? (
                <Input
                  size="xs"
                  ref={focusAndSelect}
                  defaultValue={doc.name ?? doc.title ?? ""}
                  placeholder={doc.id}
                  bgColor={darkMode ? "#3c3c3c" : "white"}
                  onClick={(event) => event.stopPropagation()}
                  onBlur={(event) => {
                    onRename(doc.id, event.target.value.trim());
                    setRenaming(undefined);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") setRenaming(undefined);
                  }}
                />
              ) : (
                <Text
                  flex={1}
                  minW={0}
                  noOfLines={1}
                  fontWeight={current ? "semibold" : "normal"}
                >
                  {documentLabel(doc)}
                </Text>
              )}
              {renaming !== doc.id && (
                <Box className="doc-actions" visibility="hidden" ml={1}>
                  <IconButton
                    aria-label="Rename"
                    title="Rename (in this browser)"
                    icon={<Icon as={VscEdit} />}
                    size="xs"
                    minW={5}
                    h={5}
                    variant="ghost"
                    color="inherit"
                    onClick={(event) => {
                      event.stopPropagation();
                      setRenaming(doc.id);
                    }}
                  />
                  {!current && (
                    <IconButton
                      aria-label="Remove from list"
                      title="Remove from list"
                      icon={<Icon as={VscClose} />}
                      size="xs"
                      minW={5}
                      h={5}
                      variant="ghost"
                      color="inherit"
                      onClick={(event) => {
                        event.stopPropagation();
                        onRemove(doc.id);
                      }}
                    />
                  )}
                </Box>
              )}
            </Flex>
          );
        })}
      </Stack>
    </>
  );
}

export default DocumentList;
