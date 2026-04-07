const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SmartEscrow", function () {
  let contract;
  let admin, buyer, seller, stranger;

  const ONE_ETH = ethers.parseEther("1.0");
  const HALF_ETH = ethers.parseEther("0.5");

  // State enum mirrors the contract
  const State = { AWAITING_DELIVERY: 0n, COMPLETE: 1n, DISPUTED: 2n, RESOLVED: 3n };

  beforeEach(async () => {
    [admin, buyer, seller, stranger] = await ethers.getSigners();
    const SmartEscrow = await ethers.getContractFactory("SmartEscrow");
    contract = await SmartEscrow.deploy();
  });

  // ─────────────────────────────────────────────
  //  Deployment
  // ─────────────────────────────────────────────
  describe("Deployment", () => {
    it("sets deployer as admin", async () => {
      expect(await contract.admin()).to.equal(admin.address);
    });

    it("starts with escrowCount = 0", async () => {
      expect(await contract.escrowCount()).to.equal(0n);
    });
  });

  // ─────────────────────────────────────────────
  //  createEscrow
  // ─────────────────────────────────────────────
  describe("createEscrow()", () => {
    it("creates an escrow and increments counter", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Pay for laptop", { value: ONE_ETH });
      expect(await contract.escrowCount()).to.equal(1n);
    });

    it("stores correct buyer, seller, amount, description", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Pay for laptop", { value: ONE_ETH });
      const [b, s, amount, state, desc] = await contract.getEscrow(1);
      expect(b).to.equal(buyer.address);
      expect(s).to.equal(seller.address);
      expect(amount).to.equal(ONE_ETH);
      expect(state).to.equal(State.AWAITING_DELIVERY);
      expect(desc).to.equal("Pay for laptop");
    });

    it("holds ETH in the contract", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Hold funds", { value: ONE_ETH });
      const balance = await ethers.provider.getBalance(await contract.getAddress());
      expect(balance).to.equal(ONE_ETH);
    });

    it("emits EscrowCreated event", async () => {
      await expect(
        contract.connect(buyer).createEscrow(seller.address, "Pay for laptop", { value: ONE_ETH })
      )
        .to.emit(contract, "EscrowCreated")
        .withArgs(1n, buyer.address, seller.address, ONE_ETH, "Pay for laptop");
    });

    it("reverts if no ETH sent", async () => {
      await expect(
        contract.connect(buyer).createEscrow(seller.address, "No money", { value: 0 })
      ).to.be.revertedWith("Must send ETH");
    });
  });

  // ─────────────────────────────────────────────
  //  confirmDelivery
  // ─────────────────────────────────────────────
  describe("confirmDelivery()", () => {
    beforeEach(async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Goods", { value: ONE_ETH });
    });

    it("transfers ETH to seller on confirm", async () => {
      const sellerBefore = await ethers.provider.getBalance(seller.address);
      await contract.connect(buyer).confirmDelivery(1);
      const sellerAfter = await ethers.provider.getBalance(seller.address);
      expect(sellerAfter - sellerBefore).to.equal(ONE_ETH);
    });

    it("sets state to COMPLETE", async () => {
      await contract.connect(buyer).confirmDelivery(1);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.COMPLETE);
    });

    it("emits DeliveryConfirmed event", async () => {
      await expect(contract.connect(buyer).confirmDelivery(1))
        .to.emit(contract, "DeliveryConfirmed")
        .withArgs(1n);
    });

    it("reverts if not buyer", async () => {
      await expect(contract.connect(stranger).confirmDelivery(1)).to.be.revertedWith("Only buyer");
    });

    it("reverts if already completed", async () => {
      await contract.connect(buyer).confirmDelivery(1);
      await expect(contract.connect(buyer).confirmDelivery(1)).to.be.revertedWith("Wrong state");
    });
  });

  // ─────────────────────────────────────────────
  //  raiseDispute
  // ─────────────────────────────────────────────
  describe("raiseDispute()", () => {
    beforeEach(async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Goods", { value: ONE_ETH });
    });

    it("sets state to DISPUTED", async () => {
      await contract.connect(buyer).raiseDispute(1);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.DISPUTED);
    });

    it("emits DisputeRaised event", async () => {
      await expect(contract.connect(buyer).raiseDispute(1))
        .to.emit(contract, "DisputeRaised")
        .withArgs(1n);
    });

    it("reverts if caller is not buyer", async () => {
      await expect(contract.connect(seller).raiseDispute(1)).to.be.revertedWith("Only buyer");
    });

    it("reverts if not in AWAITING_DELIVERY state", async () => {
      await contract.connect(buyer).confirmDelivery(1);
      await expect(contract.connect(buyer).raiseDispute(1)).to.be.revertedWith("Wrong state");
    });
  });

  // ─────────────────────────────────────────────
  //  resolveDispute
  // ─────────────────────────────────────────────
  describe("resolveDispute()", () => {
    beforeEach(async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Goods", { value: ONE_ETH });
      await contract.connect(buyer).raiseDispute(1);
    });

    it("releases funds to buyer when _releaseToBuyer = true", async () => {
      const buyerBefore = await ethers.provider.getBalance(buyer.address);
      await contract.connect(admin).resolveDispute(1, true);
      const buyerAfter = await ethers.provider.getBalance(buyer.address);
      expect(buyerAfter - buyerBefore).to.equal(ONE_ETH);
    });

    it("releases funds to seller when _releaseToBuyer = false", async () => {
      const sellerBefore = await ethers.provider.getBalance(seller.address);
      await contract.connect(admin).resolveDispute(1, false);
      const sellerAfter = await ethers.provider.getBalance(seller.address);
      expect(sellerAfter - sellerBefore).to.equal(ONE_ETH);
    });

    it("sets state to RESOLVED", async () => {
      await contract.connect(admin).resolveDispute(1, true);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.RESOLVED);
    });

    it("emits DisputeResolved event", async () => {
      await expect(contract.connect(admin).resolveDispute(1, false))
        .to.emit(contract, "DisputeResolved")
        .withArgs(1n, false);
    });

    it("reverts if caller is not admin", async () => {
      await expect(contract.connect(stranger).resolveDispute(1, true)).to.be.revertedWith("Only admin");
    });

    it("reverts if escrow is not disputed", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Fresh", { value: HALF_ETH });
      await expect(contract.connect(admin).resolveDispute(2, true)).to.be.revertedWith("Not disputed");
    });
  });

  // ─────────────────────────────────────────────
  //  Multiple escrows
  // ─────────────────────────────────────────────
  describe("Multiple escrows", () => {
    it("tracks multiple independent escrows correctly", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Escrow 1", { value: ONE_ETH });
      await contract.connect(buyer).createEscrow(seller.address, "Escrow 2", { value: HALF_ETH });

      const [, , amount1, state1] = await contract.getEscrow(1);
      const [, , amount2, state2] = await contract.getEscrow(2);

      expect(amount1).to.equal(ONE_ETH);
      expect(amount2).to.equal(HALF_ETH);
      expect(state1).to.equal(State.AWAITING_DELIVERY);
      expect(state2).to.equal(State.AWAITING_DELIVERY);
      expect(await contract.escrowCount()).to.equal(2n);
    });

    it("resolving one does not affect others", async () => {
      await contract.connect(buyer).createEscrow(seller.address, "Escrow 1", { value: ONE_ETH });
      await contract.connect(buyer).createEscrow(seller.address, "Escrow 2", { value: HALF_ETH });

      await contract.connect(buyer).confirmDelivery(1);
      const [, , , state2] = await contract.getEscrow(2);
      expect(state2).to.equal(State.AWAITING_DELIVERY);
    });
  });
});
