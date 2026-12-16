import {
  Box,
  Flex,
  HStack,
  Icon,
  IconButton,
  Text,
  Tooltip,
  useToast,
} from "@chakra-ui/react";
import Editor from "@monaco-editor/react";
import {
  KeyCode,
  KeyMod,
  editor,
} from "monaco-editor/esm/vs/editor/editor.api";
import { useEffect, useRef, useState } from "react";
import {
  VscChevronRight,
  VscFolderOpened,
  VscGist,
  VscLayoutSidebarLeft,
  VscLayoutSidebarLeftOff,
} from "react-icons/vsc";
import useLocalStorageState from "use-local-storage-state";

import rustpadRaw from "../rustpad-server/src/rustpad.rs?raw";
import ConnectionStatus from "./ConnectionStatus";
import Footer from "./Footer";
import ReadCodeConfirm from "./ReadCodeConfirm";
import Sidebar from "./Sidebar";
import animals from "./animals.json";
import languages from "./languages.json";
import Rustpad, { UserInfo } from "./rustpad";
import useHash from "./useHash";
import useRecentDocuments, {
  documentLabel,
  titleFromText,
} from "./useRecentDocuments";

function getWsUri(id: string) {
  let url = new URL(`api/socket/${id}`, window.location.href);
  url.protocol = url.protocol == "https:" ? "wss:" : "ws:";
  return url.href;
}

function generateName() {
  return "Anonymous " + animals[Math.floor(Math.random() * animals.length)];
}

function generateHue() {
  return Math.floor(Math.random() * 360);
}

function App() {
  const toast = useToast();
  const [language, setLanguage] = useState("plaintext");
  const [connection, setConnection] = useState<
    "connected" | "disconnected" | "desynchronized"
  >("disconnected");
  const [users, setUsers] = useState<Record<number, UserInfo>>({});
  const [name, setName] = useLocalStorageState("name", {
    defaultValue: generateName,
  });
  const [hue, setHue] = useLocalStorageState("hue", {
    defaultValue: generateHue,
  });
  const [editor, setEditor] = useState<editor.IStandaloneCodeEditor>();
  const [darkMode, setDarkMode] = useLocalStorageState("darkMode", {
    defaultValue: false,
  });
  const [sidebarHidden, setSidebarHidden] = useLocalStorageState(
    "sidebarHidden",
    { defaultValue: false },
  );
  const rustpad = useRef<Rustpad>();
  const id = useHash();
  const recent = useRecentDocuments(id);
  const currentDoc = recent.documents.find((doc) => doc.id === id);
  const updateRecent = recent.update;

  const [readCodeConfirmOpen, setReadCodeConfirmOpen] = useState(false);

  useEffect(() => {
    if (editor?.getModel()) {
      const model = editor.getModel()!;
      model.setValue("");
      model.setEOL(0); // LF
      rustpad.current = new Rustpad({
        uri: getWsUri(id),
        editor,
        onConnected: () => setConnection("connected"),
        onDisconnected: () => setConnection("disconnected"),
        onDesynchronized: () => {
          setConnection("desynchronized");
          toast({
            title: "Desynchronized with server",
            description: "Please save your work and refresh the page.",
            status: "error",
            duration: null,
          });
        },
        onChangeLanguage: (language) => {
          if (languages.includes(language)) {
            setLanguage(language);
          }
        },
        onChangeUsers: setUsers,
      });
      return () => {
        rustpad.current?.dispose();
        rustpad.current = undefined;
      };
    }
  }, [id, editor, toast, setUsers]);

  // Keep the first line of the document as its title in the list.
  useEffect(() => {
    const model = editor?.getModel();
    if (!editor || !model) return;
    let timer: number | undefined;
    const save = () =>
      updateRecent(id, { title: titleFromText(model.getValue()) });
    const handle = editor.onDidChangeModelContent(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 1000);
    });
    return () => {
      window.clearTimeout(timer);
      handle.dispose();
    };
  }, [editor, id, updateRecent]);

  useEffect(() => {
    if (connection === "connected") {
      rustpad.current?.setInfo({ name, hue });
    }
  }, [connection, name, hue]);

  function handleLanguageChange(language: string) {
    setLanguage(language);
    if (rustpad.current?.setLanguage(language)) {
      toast({
        title: "Language updated",
        description: (
          <>
            All users are now editing in{" "}
            <Text as="span" fontWeight="semibold">
              {language}
            </Text>
            .
          </>
        ),
        status: "info",
        duration: 2000,
        isClosable: true,
      });
    }
  }

  function handleLoadSample(confirmed: boolean) {
    if (editor?.getModel()) {
      const model = editor.getModel()!;
      const range = model.getFullModelRange();

      // If there are at least 10 lines of code, ask for confirmation.
      if (range.endLineNumber >= 10 && !confirmed) {
        setReadCodeConfirmOpen(true);
        return;
      }

      model.pushEditOperations(
        editor.getSelections(),
        [{ range, text: rustpadRaw }],
        () => null,
      );
      editor.setPosition({ column: 0, lineNumber: 0 });
      if (language !== "rust") {
        handleLanguageChange("rust");
      }
    }
  }

  function handleDarkModeChange() {
    setDarkMode(!darkMode);
  }

  // Ctrl+B / Cmd+B toggles the sidebar, as in VS Code: in the editor through
  // a Monaco keybinding, elsewhere on the page through a window listener.
  useEffect(() => {
    const toggle = () => setSidebarHidden((hidden) => !hidden);
    const onKeyDown = (event: KeyboardEvent) => {
      // Already handled by the Monaco keybinding.
      if (event.defaultPrevented) return;
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "b"
      ) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const binding = editor?.addAction({
      id: "rustpad.toggleSidebar",
      label: "Toggle Sidebar",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyB],
      run: toggle,
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      binding?.dispose();
    };
  }, [editor, setSidebarHidden]);

  return (
    <Flex
      direction="column"
      h="100vh"
      overflow="hidden"
      bgColor={darkMode ? "#1e1e1e" : "white"}
      color={darkMode ? "#cbcaca" : "inherit"}
    >
      <Box
        flexShrink={0}
        bgColor={darkMode ? "#333333" : "#e8e8e8"}
        color={darkMode ? "#cccccc" : "#383838"}
        textAlign="center"
        fontSize="sm"
        py={0.5}
      >
        Rustpad
      </Box>
      <Flex flex="1 0" minH={0}>
        <Sidebar
          hidden={sidebarHidden}
          documentId={id}
          documents={recent.documents}
          onRenameDocument={(docId, name) =>
            recent.update(docId, { name: name || undefined })
          }
          onRemoveDocument={recent.remove}
          connection={connection}
          darkMode={darkMode}
          language={language}
          currentUser={{ name, hue }}
          users={users}
          onDarkModeChange={handleDarkModeChange}
          onLanguageChange={handleLanguageChange}
          onLoadSample={() => handleLoadSample(false)}
          onChangeName={(name) => name.length > 0 && setName(name)}
          onChangeColor={() => setHue(generateHue())}
        />
        <ReadCodeConfirm
          isOpen={readCodeConfirmOpen}
          onClose={() => setReadCodeConfirmOpen(false)}
          onConfirm={() => {
            handleLoadSample(true);
            setReadCodeConfirmOpen(false);
          }}
        />

        <Flex flex={1} minW={0} h="100%" direction="column" overflow="hidden">
          <HStack
            h={6}
            spacing={1}
            color="#888888"
            fontWeight="medium"
            fontSize="13px"
            px={3.5}
            flexShrink={0}
          >
            <Tooltip
              label={`${sidebarHidden ? "Show" : "Hide"} sidebar (Ctrl+B)`}
              fontSize="xs"
              openDelay={500}
            >
              <IconButton
                aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"}
                aria-pressed={!sidebarHidden}
                icon={
                  <Icon
                    as={
                      sidebarHidden
                        ? VscLayoutSidebarLeftOff
                        : VscLayoutSidebarLeft
                    }
                  />
                }
                display={{ base: "none", sm: "inline-flex" }}
                size="xs"
                variant="ghost"
                color="inherit"
                fontSize="md"
                ml={-1.5}
                mr={0.5}
                onClick={() => setSidebarHidden(!sidebarHidden)}
              />
            </Tooltip>
            {sidebarHidden && (
              <Box display={{ base: "none", sm: "inline-flex" }} mr={1}>
                <ConnectionStatus
                  compact
                  connection={connection}
                  darkMode={darkMode}
                />
              </Box>
            )}
            <Icon as={VscFolderOpened} fontSize="md" color="blue.500" />
            <Text>documents</Text>
            <Icon as={VscChevronRight} fontSize="md" />
            <Icon as={VscGist} fontSize="md" color="purple.500" />
            <Text noOfLines={1} title={`#${id}`}>
              {currentDoc ? documentLabel(currentDoc) : id}
            </Text>
          </HStack>
          <Box flex={1} minH={0}>
            <Editor
              theme={darkMode ? "vs-dark" : "vs"}
              language={language}
              options={{
                automaticLayout: true,
                fontSize: 13,
              }}
              onMount={(editor) => setEditor(editor)}
            />
          </Box>
        </Flex>
      </Flex>
      <Footer />
    </Flex>
  );
}

export default App;
