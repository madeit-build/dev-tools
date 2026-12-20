# The least a NixOS configuration needs to evaluate, and the units the other
# module's units depend on.
{
  boot.loader.grub.enable = false;
  fileSystems."/" = {
    device = "/dev/null";
    fsType = "ext4";
  };
  system.stateVersion = "26.05";

  systemd.services.db = {
    description = "the database";
    wantedBy = [ "multi-user.target" ];
    serviceConfig.ExecStart = "/bin/sh -c 'sleep infinity'";
  };

  # Required from the other side: requiredBy on this unit is a requires on that one.
  systemd.services.schema = {
    description = "apply the schema";
    requires = [ "db.service" ];
    after = [ "db.service" ];
    requiredBy = [ "report.service" ];
    serviceConfig = {
      Type = "oneshot";
      ExecStart = "/bin/sh -c 'true'";
    };
  };
}
