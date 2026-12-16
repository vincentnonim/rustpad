import { Flex, Icon, Text, Tooltip } from "@chakra-ui/react";
import { VscRemote } from "react-icons/vsc";

const env = import.meta.env;
const sha = typeof env.VITE_SHA === "string" ? env.VITE_SHA.slice(0, 7) : "";
const release = typeof env.VITE_VERSION === "string" ? env.VITE_VERSION : "";

/** Release tag (e.g. "v1.1.1") when built from a tag, else the commit. */
const version = release || (sha ? `(${sha})` : "(development)");

function Footer() {
  return (
    <Flex h="22px" bgColor="#0071c3" color="white">
      <Flex
        h="100%"
        bgColor="#09835c"
        pl={2.5}
        pr={4}
        fontSize="sm"
        align="center"
      >
        <Icon as={VscRemote} mb={-0.5} mr={1} />
        <Tooltip
          label={sha ? `commit ${sha}` : undefined}
          isDisabled={!release || !sha}
          placement="top-start"
        >
          <Text fontSize="xs">Rustpad {version}</Text>
        </Tooltip>
      </Flex>
    </Flex>
  );
}

export default Footer;
