# A second module, so provenance has two files of this flake to tell apart,
# and one unit for each relation a stop can or cannot travel through.
{
  # wants, and so keeps running when the schema unit stops.
  systemd.services.night = {
    description = "the night job";
    wants = [ "schema.service" ];
    after = [ "schema.service" ];
    requires = [ "db.service" ];
    restartIfChanged = false;
    serviceConfig = {
      Type = "oneshot";
      User = "night";
      # The argument must never reach a fact.
      ExecStart = "/bin/sh -c 'echo --token hunter2'";
    };
  };

  systemd.timers.night = {
    description = "nightly";
    wantedBy = [ "timers.target" ];
    partOf = [ "db.service" ];
    timerConfig.OnCalendar = "*-*-* 04:30:00";
  };

  systemd.services.report = {
    description = "the report";
    serviceConfig.ExecStart = "/bin/sh -c 'true'";
  };

  systemd.services.strict = {
    description = "needs the schema to be up already";
    requisite = [ "schema.service" ];
    bindsTo = [ "db.service" ];
    serviceConfig.ExecStart = "/bin/sh -c 'true'";
  };
}
