import { useEffect, useState } from "react";
import { getPlayableThumbnail } from "./api.js";
import { t } from "./i18n.js";

type ThumbnailState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "unavailable" }
  | { status: "failed" };

export function NodeThumbnailPage({
  projectId,
  nodeId,
}: {
  projectId: string;
  nodeId: string;
}) {
  const [thumbnail, setThumbnail] = useState<ThumbnailState>({
    status: "loading",
  });

  useEffect(() => {
    let disposed = false;
    let objectUrl: string | undefined;
    setThumbnail({ status: "loading" });

    void getPlayableThumbnail(projectId, nodeId)
      .then((blob) => {
        if (disposed) return;
        if (!blob) {
          setThumbnail({ status: "unavailable" });
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setThumbnail({ status: "ready", url: objectUrl });
      })
      .catch(() => {
        if (!disposed) setThumbnail({ status: "failed" });
      });

    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, nodeId]);

  return (
    <main className="playable-thumbnail-page" aria-label={t("nodeThumbnail.pageTitle")}>
      {thumbnail.status === "ready" ? (
        <img src={thumbnail.url} alt={t("nodeThumbnail.imageAlt")} />
      ) : (
        <p
          className="playable-thumbnail-page-state"
          role={thumbnail.status === "failed" ? "alert" : "status"}
        >
          {thumbnail.status === "loading"
            ? t("nodeThumbnail.loading")
            : thumbnail.status === "unavailable"
              ? t("nodeThumbnail.unavailable")
              : t("nodeThumbnail.failed")}
        </p>
      )}
    </main>
  );
}
