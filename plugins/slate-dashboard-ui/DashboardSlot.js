"use client";

import PropTypes from "prop-types";

// Trusted build-time dashboard slots. All are empty by default, so nothing
// renders until you register your own client components here:
//
//   import MyNavItem from "@/shared/components/MyNavItem";
//   import MyHeaderAction from "@/shared/components/MyHeaderAction";
//   import MyEndpointTool from "@/shared/components/MyEndpointTool";
//
//   const slots = {
//     "sidebar.navigation": [MyNavItem],
//     "header.actions": [MyHeaderAction],
//     "endpoint.tools": [MyEndpointTool],
//   };
//
// "sidebar.navigation" renders at the end of the sidebar navigation and
// receives { onClose }. "header.actions" renders at the end of the header's
// right-hand actions and receives no props. "endpoint.tools" renders in the
// endpoint page's tools area and receives no props. Components are bundled
// statically.
const slots = {
  "sidebar.navigation": [],
  "header.actions": [],
  "endpoint.tools": [],
};

export default function DashboardSlot({ name, ...props }) {
  const components = slots[name];
  if (!components?.length) return null;
  return components.map((Component, index) => <Component key={index} {...props} />);
}

DashboardSlot.propTypes = {
  name: PropTypes.oneOf(["sidebar.navigation", "header.actions", "endpoint.tools"]).isRequired,
};
