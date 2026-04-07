// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract SmartEscrow {
    enum State { AWAITING_DELIVERY, COMPLETE, DISPUTED, RESOLVED }

    struct Escrow {
        address payable buyer;
        address payable seller;
        uint amount;
        State state;
        string description;
    }

    mapping(uint => Escrow) public escrows;
    uint public escrowCount;
    address public admin;

    event EscrowCreated(uint indexed escrowId, address buyer, address seller, uint amount, string description);
    event DeliveryConfirmed(uint indexed escrowId);
    event DisputeRaised(uint indexed escrowId);
    event DisputeResolved(uint indexed escrowId, bool releasedToBuyer);

    constructor() {
        admin = msg.sender;
    }

    function createEscrow(address payable _seller, string memory _description)
        external payable returns (uint) {
        require(msg.value > 0, "Must send ETH");
        escrowCount++;
        escrows[escrowCount] = Escrow({
            buyer: payable(msg.sender),
            seller: _seller,
            amount: msg.value,
            state: State.AWAITING_DELIVERY,
            description: _description
        });
        emit EscrowCreated(escrowCount, msg.sender, _seller, msg.value, _description);
        return escrowCount;
    }

    function confirmDelivery(uint _escrowId) external {
        Escrow storage e = escrows[_escrowId];
        require(msg.sender == e.buyer, "Only buyer");
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.COMPLETE;
        releasePayment(_escrowId);
        emit DeliveryConfirmed(_escrowId);
    }

    function releasePayment(uint _escrowId) internal {
        Escrow storage e = escrows[_escrowId];
        e.seller.transfer(e.amount);
    }

    function raiseDispute(uint _escrowId) external {
        Escrow storage e = escrows[_escrowId];
        require(msg.sender == e.buyer, "Only buyer");
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.DISPUTED;
        emit DisputeRaised(_escrowId);
    }

    function resolveDispute(uint _escrowId, bool _releaseToBuyer) external {
        require(msg.sender == admin, "Only admin");
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.DISPUTED, "Not disputed");
        e.state = State.RESOLVED;
        if (_releaseToBuyer) {
            e.buyer.transfer(e.amount);
        } else {
            e.seller.transfer(e.amount);
        }
        emit DisputeResolved(_escrowId, _releaseToBuyer);
    }

    function getEscrow(uint _escrowId) external view returns (
        address buyer, address seller, uint amount, uint state, string memory description
    ) {
        Escrow storage e = escrows[_escrowId];
        return (e.buyer, e.seller, e.amount, uint(e.state), e.description);
    }
}
