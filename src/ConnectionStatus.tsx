import { Box, HStack, Icon, Text, Tooltip } from "@chakra-ui/react";
import { VscCircleFilled } from "react-icons/vsc";

type ConnectionStatusProps = {
  connection: "connected" | "disconnected" | "desynchronized";
  darkMode: boolean;
  /** Only show the colored dot, with the message in a tooltip. */
  compact?: boolean;
};

const colors = {
  connected: "green.500",
  disconnected: "orange.500",
  desynchronized: "red.500",
};

const messages = {
  connected: "You are connected!",
  disconnected: "Connecting to the server...",
  desynchronized: "Disconnected, please refresh.",
};

function ConnectionStatus({
  connection,
  darkMode,
  compact = false,
}: ConnectionStatusProps) {
  if (compact) {
    return (
      <Tooltip label={messages[connection]} fontSize="xs">
        <Box as="span" display="inline-flex" role="status">
          <Icon
            as={VscCircleFilled}
            color={colors[connection]}
            aria-label={messages[connection]}
          />
        </Box>
      </Tooltip>
    );
  }

  return (
    <HStack spacing={1}>
      <Icon as={VscCircleFilled} color={colors[connection]} />
      <Text
        fontSize="sm"
        fontStyle="italic"
        color={darkMode ? "gray.300" : "gray.600"}
      >
        {messages[connection]}
      </Text>
    </HStack>
  );
}

export default ConnectionStatus;
