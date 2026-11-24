import path from "path"
import { app } from "electron"
import { resolveAppDataPath } from "./appDataPath"

/**
 * 将 Electron 的 userData / sessionData / temp 固定到便携数据目录。
 * 必须在初始化数据库和启动后端之前调用。
 */
function configureAppDataPath(repoRoot: string): string {
	const dataPath = resolveAppDataPath({
		isPackaged: app.isPackaged,
		repoRoot,
		exePath: app.getPath("exe"),
	})

	if (app.getPath("userData") !== dataPath) {
		app.setPath("userData", dataPath)
	}
	app.setPath("sessionData", path.join(dataPath, "session"))
	app.setPath("temp", path.join(dataPath, "temp"))
	return dataPath
}

export { configureAppDataPath }
