export class SidebarState {
  open = $state(true);
  mobile_open = $state(false);

  toggle = () => {
    this.open = !this.open;
  };

  open_mobile = () => {
    this.mobile_open = true;
  };

  close_mobile = () => {
    this.mobile_open = false;
  };

  toggle_mobile = () => {
    this.mobile_open = !this.mobile_open;
  };

  set_mobile_open = (open: boolean) => {
    this.mobile_open = open;
  };
}

export const sidebar_state = new SidebarState();
