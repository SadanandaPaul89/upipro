const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("SmartEscrow V3 (Fiat)", function () {
  let contract;
  let admin, stranger;

  const FIVE_HUNDRED_RUPEES = 500n;
  const TWO_HUNDRED_RUPEES = 200n;
  const SIX_HOURS = 6 * 60 * 60;

  // State enum
  const State = {
    AWAITING_DELIVERY: 0n,
    COMPLETE: 1n,
    DISPUTED: 2n,
    RESOLVED: 3n,
    EXPIRED: 4n,
  };

  beforeEach(async () => {
    [admin, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("SmartEscrow");
    contract = await Factory.deploy();
  });

  // ───────── Deployment ─────────
  describe("Deployment", () => {
    it("sets deployer as admin", async () => {
      expect(await contract.admin()).to.equal(admin.address);
    });

    it("starts with escrowCount = 0 and zero fiat volume", async () => {
      expect(await contract.escrowCount()).to.equal(0n);
      expect(await contract.totalFiatVolume()).to.equal(0n);
    });

    it("CLAIM_WINDOW equals 6 hours", async () => {
      expect(await contract.CLAIM_WINDOW()).to.equal(BigInt(SIX_HOURS));
    });
  });

  // ───────── createEscrow ─────────
  describe("createEscrow()", () => {
    it("creates an escrow with UPI IDs, Rupee integer, and deadline", async () => {
      const tx = await contract.createEscrow("buyer@paytm", "seller@gpay", FIVE_HUNDRED_RUPEES, "Laptop payment");
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt.blockNumber);

      expect(await contract.escrowCount()).to.equal(1n);
      expect(await contract.totalFiatVolume()).to.equal(FIVE_HUNDRED_RUPEES);

      const [buyerUpi, sellerUpi, amountRupees, state, description, deadline] =
        await contract.getEscrow(1);

      expect(buyerUpi).to.equal("buyer@paytm");
      expect(sellerUpi).to.equal("seller@gpay");
      expect(amountRupees).to.equal(FIVE_HUNDRED_RUPEES);
      expect(state).to.equal(State.AWAITING_DELIVERY);
      expect(description).to.equal("Laptop payment");
      expect(deadline).to.equal(BigInt(block.timestamp + SIX_HOURS));
    });

    it("emits EscrowCreated event", async () => {
      await expect(
        contract.createEscrow("a@upi", "b@upi", FIVE_HUNDRED_RUPEES, "Test")
      ).to.emit(contract, "EscrowCreated");
    });

    it("reverts if amount is 0", async () => {
      await expect(
        contract.createEscrow("a@upi", "b@upi", 0n, "No money")
      ).to.be.revertedWith("Amount must be greater than 0");
    });

    it("reverts if buyer UPI is empty", async () => {
      await expect(
        contract.createEscrow("", "b@upi", 100n, "Missing buyer")
      ).to.be.revertedWith("Buyer UPI required");
    });

    it("reverts if seller UPI is empty", async () => {
      await expect(
        contract.createEscrow("a@upi", "", 100n, "Missing seller")
      ).to.be.revertedWith("Seller UPI required");
    });

    it("reverts if caller is not admin", async () => {
      await expect(
        contract.connect(stranger).createEscrow("a@upi", "b@upi", 100n, "Not admin")
      ).to.be.revertedWith("Only admin");
    });
  });

  // ───────── confirmDelivery ─────────
  describe("confirmDelivery()", () => {
    beforeEach(async () => {
      await contract.createEscrow("buyer@upi", "seller@upi", FIVE_HUNDRED_RUPEES, "Goods");
    });

    it("sets state to COMPLETE", async () => {
      await contract.confirmDelivery(1);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.COMPLETE);
    });

    it("emits DeliveryConfirmed event", async () => {
      await expect(contract.confirmDelivery(1))
        .to.emit(contract, "DeliveryConfirmed")
        .withArgs(1n);
    });

    it("reverts if not admin", async () => {
      await expect(contract.connect(stranger).confirmDelivery(1)).to.be.revertedWith("Only admin");
    });

    it("reverts if wrong state", async () => {
      await contract.confirmDelivery(1);
      await expect(contract.confirmDelivery(1)).to.be.revertedWith("Wrong state");
    });
  });

  // ───────── raiseDispute ─────────
  describe("raiseDispute()", () => {
    beforeEach(async () => {
      await contract.createEscrow("buyer@upi", "seller@upi", FIVE_HUNDRED_RUPEES, "Goods");
    });

    it("sets state to DISPUTED", async () => {
      await contract.raiseDispute(1, "buyer@upi");
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.DISPUTED);
    });

    it("emits DisputeRaised event", async () => {
      await expect(contract.raiseDispute(1, "buyer@upi"))
        .to.emit(contract, "DisputeRaised")
        .withArgs(1n, "buyer@upi");
    });

    it("reverts if not admin", async () => {
      await expect(
        contract.connect(stranger).raiseDispute(1, "buyer@upi")
      ).to.be.revertedWith("Only admin");
    });

    it("reverts if wrong state", async () => {
      await contract.confirmDelivery(1);
      await expect(contract.raiseDispute(1, "buyer@upi")).to.be.revertedWith("Wrong state");
    });
  });

  // ───────── resolveDispute ─────────
  describe("resolveDispute()", () => {
    beforeEach(async () => {
      await contract.createEscrow("buyer@upi", "seller@upi", FIVE_HUNDRED_RUPEES, "Goods");
      await contract.raiseDispute(1, "buyer@upi");
    });

    it("resolves (releaseToBuyer=true)", async () => {
      await contract.resolveDispute(1, true);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.RESOLVED);
    });

    it("resolves (releaseToBuyer=false)", async () => {
      await contract.resolveDispute(1, false);
      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.RESOLVED);
    });

    it("emits DisputeResolved event", async () => {
      await expect(contract.resolveDispute(1, true))
        .to.emit(contract, "DisputeResolved")
        .withArgs(1n, true);
    });

    it("reverts if not admin", async () => {
      await expect(
        contract.connect(stranger).resolveDispute(1, true)
      ).to.be.revertedWith("Only admin");
    });

    it("reverts if not disputed", async () => {
      await contract.createEscrow("a@upi", "b@upi", TWO_HUNDRED_RUPEES, "Fresh");
      await expect(contract.resolveDispute(2, true)).to.be.revertedWith("Not disputed");
    });
  });

  // ───────── claimAfterDeadline ─────────
  describe("claimAfterDeadline()", () => {
    beforeEach(async () => {
      await contract.createEscrow("buyer@upi", "seller@upi", FIVE_HUNDRED_RUPEES, "Goods");
    });

    it("changes state to expired after 6 hours", async () => {
      await time.increase(SIX_HOURS);
      await contract.claimAfterDeadline(1);

      const [, , , state] = await contract.getEscrow(1);
      expect(state).to.equal(State.EXPIRED);
    });

    it("emits EscrowExpired event", async () => {
      await time.increase(SIX_HOURS);
      await expect(contract.claimAfterDeadline(1))
        .to.emit(contract, "EscrowExpired")
        .withArgs(1n);
    });

    it("anyone can trigger (not just admin)", async () => {
      await time.increase(SIX_HOURS);
      await expect(contract.connect(stranger).claimAfterDeadline(1)).to.not.be.reverted;
    });

    it("reverts if deadline not reached", async () => {
      await expect(contract.claimAfterDeadline(1)).to.be.revertedWith("Deadline not reached");
    });

    it("reverts if wrong state (already completed)", async () => {
      await contract.confirmDelivery(1);
      await time.increase(SIX_HOURS);
      await expect(contract.claimAfterDeadline(1)).to.be.revertedWith("Wrong state");
    });
  });

  // ───────── Multiple Escrows ─────────
  describe("Multiple escrows", () => {
    it("tracks independent escrows and aggregates volume", async () => {
      await contract.createEscrow("a@upi", "b@upi", FIVE_HUNDRED_RUPEES, "E1");
      await contract.createEscrow("c@upi", "d@upi", TWO_HUNDRED_RUPEES, "E2");

      const [, , amount1] = await contract.getEscrow(1);
      const [, , amount2] = await contract.getEscrow(2);

      expect(amount1).to.equal(FIVE_HUNDRED_RUPEES);
      expect(amount2).to.equal(TWO_HUNDRED_RUPEES);
      expect(await contract.escrowCount()).to.equal(2n);
      expect(await contract.totalFiatVolume()).to.equal(FIVE_HUNDRED_RUPEES + TWO_HUNDRED_RUPEES);
    });
  });
});
