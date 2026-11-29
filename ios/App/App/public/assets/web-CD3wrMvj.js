import { z as WebPlugin } from "./index-fmtoQqho.js";
// node_modules/@otakit/capacitor-updater/dist/esm/web.js
/**
* Web implementation of the native bridge.
* Most methods are no-ops since OTA updates don't apply to web.
*/
var OtaKitWeb = class OtaKitWeb extends WebPlugin {
	BUILTIN_BUNDLE = {
		id: "builtin",
		version: "0.0.0",
		status: "builtin"
	};
	async getState() {
		return {
			current: this.BUILTIN_BUNDLE,
			fallback: this.BUILTIN_BUNDLE,
			staged: null,
			builtinVersion: this.BUILTIN_BUNDLE.version,
			rollout: null,
			preview: null
		};
	}
	async check() {
		console.warn("OtaKit.check() is not supported on web");
		return { kind: "no_update" };
	}
	async download() {
		console.warn("OtaKit.download() is not supported on web");
		return { kind: "no_update" };
	}
	async apply() {
		console.warn("OtaKit.apply() is not supported on web");
		throw new Error("OtaKit.apply() is not supported on web");
	}
	async update() {
		await this.download();
	}
	async notifyAppReady() {}
	async stopPreview() {}
	async getUnseenReleaseNotes() {
		return null;
	}
	async markReleaseNotesSeen() {}
	async getLastFailure() {
		return null;
	}
	static OVERRIDE_CHANNEL_KEY = "otakit_override_channel";
	static isValidChannelName(name) {
		if (!/^[A-Za-z0-9._-]{1,64}$/.test(name) || name.includes("..") || name === ".") return false;
		const lower = name.toLowerCase();
		return lower !== "base" && lower !== "default";
	}
	async setChannel(options) {
		if (options.channel === null) {
			window.localStorage.removeItem(OtaKitWeb.OVERRIDE_CHANNEL_KEY);
			return;
		}
		if (!OtaKitWeb.isValidChannelName(options.channel)) throw new Error(`Invalid channel name '${options.channel}': use 1-64 letters, numbers, '.', '_' or '-' (reserved names: base, default)`);
		window.localStorage.setItem(OtaKitWeb.OVERRIDE_CHANNEL_KEY, options.channel);
	}
	async getChannel() {
		const override = window.localStorage.getItem(OtaKitWeb.OVERRIDE_CHANNEL_KEY);
		if (override !== null) return {
			channel: override,
			source: "override"
		};
		return {
			channel: null,
			source: "config"
		};
	}
};
export { OtaKitWeb };
