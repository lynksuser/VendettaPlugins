import { FluxDispatcher } from "@vendetta/metro/common";
import { before, instead } from "@vendetta/patcher";
import { findByProps, findByName } from "@vendetta/metro";
import { logger } from "@vendetta";
import { storage } from "@vendetta/plugin";
import Settings from "./settings";

const RowManager = findByName("RowManager");
const { isBlocked, isIgnored } = findByProps("isBlocked", "isIgnored");

const pluginName = "RealBlockAndIgnore";

const isFilteredUser = (id) => {
    if (!id) return false;
    if (storage.blocked && isBlocked(id)) return true;
    if (storage.ignored && isIgnored(id)) return true;
    return false;
};

const filterReplies = (msg) => {
    if (!msg) return false;
    if (isFilteredUser(msg.author?.id)) return true;
    if (storage.removeReplies && msg.referenced_message) {
        if (isFilteredUser(msg.referenced_message.author?.id)) return true;
    }
    return false;
};

let patches = [];

const startPlugin = () => {
    try {
        const unpatchDispatch = instead("dispatch", FluxDispatcher, (args, orig) => {
            const [event] = args;
            if (!event || typeof event.type !== "string")
                return orig.apply(FluxDispatcher, args);

            switch (event.type) {
                // History fetch: strip filtered messages from the batch.
                case "LOAD_MESSAGES_SUCCESS": {
                    if (Array.isArray(event.messages)) {
                        event.messages = event.messages.filter((m) => !filterReplies(m));
                    }
                    break;
                }

                // live message from blocked/ignored user
                case "MESSAGE_CREATE":
                case "MESSAGE_UPDATE": {
                    if (storage.preventResurface && isFilteredUser(event.message?.author?.id)) {
                        return; // do NOT call the original dispatch
                    }
                    break;
                }
            }

            return orig.apply(FluxDispatcher, args);
        });
        patches.push(unpatchDispatch);

        // hide anything that still renders
        const unpatchRender = before("generate", RowManager.prototype, ([data]) => {
            if (filterReplies(data.message)) {
                data.renderContentOnly = true;
                data.message.content = null;
                data.message.reactions = [];
                data.message.canShowComponents = false;
                if (data.rowType === 2) {
                    data.roleStyle = "";
                    data.text = "[Filtered message. Check plugin settings.]";
                    data.revealed = false;
                    data.content = [];
                }
            }
        });
        patches.push(unpatchRender);

        logger.log(`${pluginName} loaded.`);
    } catch (err) {
        logger.error(`[${pluginName} Error]`, err);
    }
};

export default {
    onLoad: () => {
        storage.blocked ??= true;
        storage.ignored ??= true;
        storage.removeReplies ??= true;
        storage.preventResurface ??= true;
        startPlugin();
    },
    onUnload: () => {
        for (const unpatch of patches) unpatch();
        patches = [];
        logger.log(`${pluginName} unloaded.`);
    },
    settings: Settings,
};
