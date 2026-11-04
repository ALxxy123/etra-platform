import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { backendPost } from "../../lib/backendClient";
import { readBackendUser } from "../../lib/cartStorage";
import { RoomPage } from "../live-room/RoomPage";
import { classroomApi } from "../live-room/roomApi";

export function LiveClassroomPage() {
  const { id = "" } = useParams();
  return <Classroom key={id} id={id} />;
}

function Classroom({ id }: { id: string }) {
  const navigate = useNavigate();
  const api = useMemo(() => classroomApi(id), [id]);
  const role = readBackendUser()?.role;
  // Back destinations are role-scoped dashboards; courseId arrives with status.
  const backPath = role === "ADMIN" ? "/admin/live" : role === "MENTOR" ? "/mentor/sessions" : "/student/bootcamps";
  return (
    <RoomPage
      api={api}
      roomPath={`/live-classroom/${id}`}
      backPath={backPath}
      backLabel={role === "ADMIN" ? "مركز البث" : "لوحتي"}
      onNavigate={(path) => navigate(path)}
      onConnected={(status) => {
        if (!status.canPublish) {
          // Reuse the existing idempotent attendance policy after media joins.
          void backendPost(`/sessions/${id}/attendance`, {}).catch(() => undefined);
        }
      }}
    />
  );
}
