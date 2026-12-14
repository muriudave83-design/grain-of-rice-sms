import { Outlet } from "react-router-dom";

const StudentLayout = () => {
  return (
    <div style={{ background: "#f1f5f9", minHeight: "100vh" }}>
      <Outlet />
    </div>
  );
};

export default StudentLayout;