{
  description = "orrery2 test fixture: one host whose units depend on each other every way systemd allows";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    {
      nixosConfigurations.testbox = nixpkgs.lib.nixosSystem {
        system = "x86_64-linux";
        modules = [
          ./base.nix
          ./night.nix
        ];
      };
    };
}
